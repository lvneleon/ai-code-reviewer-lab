"use strict";

const { evaluateAiPolicy } = require("./policy-gate.cjs");
const { reviewStatic } = require("./static-review.cjs");
const { safeFixture } = require("./ai-adapter-sim.cjs");

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "openai/gpt-oss-20b";
const ACTIONS = ["inspect-test-coverage", "check-configuration", "no-action"];
const MAX_RESPONSE_BYTES = 32 * 1024;
const KNOWN_RULES = new Set(["audit-disabled", "validation-disabled", "verbose-logging"]);

async function readBounded(response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, output = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(output + decoder.decode());
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      output += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function createGroqPilot({ enabled = false, fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  let used = false;
  return async function reviewWithGroq(input, policy, attestation, apiKey) {
    const staticReport = reviewStatic(input);
    const result = (status, reason, requestCount = 0, suggestion = null, usageTokens = null) => ({
      staticReport,
      ai: { status, reason, requestCount, suggestion, usageTokens }
    });
    if (enabled !== true) return result("skipped", "disabled");
    if (used) return result("skipped", "pilot-already-used");
    if (staticReport.status !== "complete" || !safeFixture(input)) return result("skipped", "synthetic-only");
    if (policy?.projectId !== "synthetic" || policy.provider !== "groq"
      || evaluateAiPolicy(policy).aiAllowed !== true) return result("skipped", "policy-denied");
    const age = Date.now() - attestation?.checkedAtMs;
    if (!Number.isSafeInteger(attestation?.checkedAtMs) || age < 0 || age > 15 * 60_000
      || attestation.projectBindingVerified !== true || attestation.zdrEnabled !== true
      || attestation.plan !== "free" || attestation.quota !== "safe" || attestation.oneRequestApproved !== true) {
      return result("skipped", "runtime-not-cleared");
    }
    if (typeof apiKey !== "string" || !/^[a-zA-Z0-9_-]{16,512}$/.test(apiKey)
      || typeof fetchImpl !== "function" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 20000) {
      return result("skipped", "missing-or-invalid-runtime");
    }
    const ruleId = staticReport.findings[0]?.ruleId;
    if (!KNOWN_RULES.has(ruleId)) return result("skipped", "no-eligible-finding");

    const controller = new AbortController();
    let timer;
    const timedOut = Symbol("timeout");
    const call = async () => {
      const response = await fetchImpl(ENDPOINT, {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
        body: JSON.stringify({
          model: MODEL, reasoning_effort: "low", max_completion_tokens: 256,
          messages: [{ role: "user", content: "Synthetic test only. Suggest an action for rule: " + ruleId }],
          response_format: { type: "json_schema", json_schema: { name: "synthetic_pilot", strict: true,
            schema: { type: "object", additionalProperties: false, required: ["action"],
              properties: { action: { type: "string", enum: ACTIONS } } } } }
        })
      });
      if (!response.ok) {
        if (response.body) void response.body.cancel().catch(() => {});
        return { failed: response.status === 429 ? "rate-limited" : "provider-http-error" };
      }
      return { data: await readBounded(response) };
    };

    used = true;
    try {
      const outcome = await Promise.race([
        new Promise(resolve => {
          timer = setTimeout(() => { resolve(timedOut); controller.abort(); }, timeoutMs);
        }),
        call()
      ]);
      if (outcome === timedOut) return result("incomplete", "timeout", 1);
      if (outcome.failed) return result("incomplete", outcome.failed, 1);
      const data = outcome.data;
      const choice = data?.choices?.[0];
      let value;
      try { value = JSON.parse(choice?.message?.content); } catch { value = null; }
      if (data?.model !== MODEL || !Array.isArray(data.choices) || data.choices.length !== 1
        || choice.finish_reason !== "stop" || choice.message?.refusal
        || !value || typeof value !== "object" || Array.isArray(value)
        || Object.keys(value).join(",") !== "action" || !ACTIONS.includes(value.action)) {
        return result("incomplete", "invalid-response", 1);
      }
      const tokens = data?.usage?.total_tokens;
      return result("completed", "validated-suggestion", 1, { ruleId, action: value.action },
        Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : null);
    } catch {
      return result("incomplete", "request-or-response-error", 1);
    } finally {
      clearTimeout(timer);
    }
  };
}

module.exports = { createGroqPilot };
