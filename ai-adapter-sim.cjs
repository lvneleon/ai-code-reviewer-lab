"use strict";

const { evaluateAiPolicy } = require("./policy-gate.cjs");
const { reviewStatic } = require("./static-review.cjs");

const MODEL = "groq-simulation-v1";
const PROVIDER = "groq";
const allowedRules = new Set(["audit-disabled", "validation-disabled", "verbose-logging"]);
const allowedActions = new Set(["inspect-test-coverage", "check-configuration", "no-action"]);

function safeFixture(input) {
  return input?.repository === "example/synthetic" && input?.diffComplete === true
    && Array.isArray(input.files) && input.files.length > 0 && input.files.length <= 8
    && input.files.every(file => file?.path === "review-guard.conf" && typeof file.patch === "string"
      && file.patch.length <= 4096 && file.patch.split(/\r?\n/).every(line =>
        /^@@ -[0-9]+(?:,[0-9]+)? \+[0-9]+(?:,[0-9]+)? @@$/.test(line)
        || /^[ +\-](?:audit|validation|verbose)=(?:on|off)$/.test(line)
        || line === ""));
}

function validate(value, presentRules) {
  if (!value || value.status !== "ok" || !Array.isArray(value.suggestions)
      || value.suggestions.length > 10 || Object.keys(value).sort().join(",") !== "status,suggestions") return null;
  const out = [];
  for (const row of value.suggestions) {
    if (!row || Object.keys(row).sort().join(",") !== "action,ruleId"
        || !presentRules.has(row.ruleId) || !allowedActions.has(row.action)) return null;
    out.push({ ruleId: row.ruleId, action: row.action });
  }
  return out;
}

async function attempt(transport, payload, timeoutMs) {
  const controller = new AbortController();
  const timeoutResult = Symbol("timeout");
  let timer;
  try {
    const response = await Promise.race([
      new Promise(resolve => {
        timer = setTimeout(() => {
          resolve(timeoutResult);
          controller.abort();
        }, timeoutMs);
      }),
      Promise.resolve().then(() => transport(payload, { signal: controller.signal }))
    ]);
    if (response === timeoutResult) return { kind: "timeout" };
    if (response?.status === "transient-before-send") return { kind: "retry" };
    return { kind: "response", response };
  } catch {
    return { kind: "transport-error" };
  } finally {
    clearTimeout(timer);
  }
}

async function simulateAiReview(input, policyRequest, runtime, mockTransport) {
  const staticReport = reviewStatic(input);
  const finish = (status, reason, attempts, suggestions = []) => ({
    staticReport,
    simulation: { status, reason, attempts, suggestions }
  });
  if (staticReport.status !== "complete" || !safeFixture(input)) {
    return finish("skipped", "unapproved-synthetic-input", 0);
  }
  if (policyRequest?.projectId !== "synthetic" || policyRequest.provider !== PROVIDER
      || evaluateAiPolicy(policyRequest).aiAllowed !== true) {
    return finish("skipped", "policy-denied", 0);
  }
  if (runtime?.mode !== "mock" || runtime.zdrVerified !== true || runtime.quota !== "safe"
      || runtime.zeroCost !== true || runtime.model !== MODEL
      || !Number.isInteger(runtime.attemptBudget) || runtime.attemptBudget < 1
      || !Number.isInteger(runtime.timeoutMs) || runtime.timeoutMs < 1 || runtime.timeoutMs > 5000
      || typeof mockTransport !== "function") {
    return finish("skipped", "runtime-not-cleared", 0);
  }

  const ruleIds = [...new Set(staticReport.findings.map(row => row.ruleId).filter(id => allowedRules.has(id)))];
  const presentRules = new Set(ruleIds);
  const payload = Object.freeze({ model: MODEL, ruleIds: Object.freeze(ruleIds) });
  let result = await attempt(mockTransport, payload, runtime.timeoutMs);
  let attempts = 1;
  if (result.kind === "retry" && runtime.attemptBudget >= 2) {
    result = await attempt(mockTransport, payload, runtime.timeoutMs);
    attempts++;
  }
  if (result.kind !== "response") return finish("incomplete", result.kind, attempts);
  const suggestions = validate(result.response, presentRules);
  return suggestions === null
    ? finish("incomplete", "invalid-response", attempts)
    : finish("completed", "mock-response-validated", attempts, suggestions);
}

module.exports = { simulateAiReview, safeFixture };
