"use strict";

const { createHash } = require("node:crypto");

const validId = (value) => typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value);
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const validProviders = (value) => Array.isArray(value)
  && [...value].every(validId) && new Set(value).size === value.length;
const decision = (review, reason, aiAllowed = false) => ({ review, reason, aiAllowed });

function evaluateAiPolicy(request) {
  if (!isRecord(request) || !validId(request.projectId) || !validId(request.provider)) {
    return decision("incomplete", "invalid-request");
  }
  const { policyText, expectedSha256, controls, projectId, provider } = request;
  if (policyText === undefined || policyText === null) {
    return decision("static-only", "missing-policy");
  }
  if (typeof policyText !== "string" || Buffer.byteLength(policyText) > 65536
      || typeof expectedSha256 !== "string" || !/^[a-f0-9]{64}$/.test(expectedSha256)
      || createHash("sha256").update(policyText, "utf8").digest("hex") !== expectedSha256) {
    return decision("incomplete", "invalid-policy-integrity");
  }

  let policy;
  try {
    policy = JSON.parse(policyText);
  } catch {
    return decision("incomplete", "invalid-policy");
  }
  if (!isRecord(policy) || policy.schemaVersion !== 1 || policy.projectId !== projectId
      || !validProviders(policy.approvedProviders)
      || (policy.aiProcessing !== undefined && !["allowed", "denied"].includes(policy.aiProcessing))) {
    return decision("incomplete", "invalid-policy");
  }
  if (policy.aiProcessing !== "allowed") {
    return decision("static-only", "consent-not-granted");
  }
  if (!isRecord(controls) || controls.globalDisabled !== false) {
    return decision("static-only", "global-disabled-or-unknown");
  }
  if (!isRecord(controls.projectDisabledById) || !Object.hasOwn(controls.projectDisabledById, projectId)
      || controls.projectDisabledById[projectId] !== false) {
    return decision("static-only", "project-disabled-or-unknown");
  }
  if (controls.securityCleared !== true || controls.privacyCleared !== true || controls.costCleared !== true) {
    return decision("static-only", "global-guard-not-cleared");
  }
  if (!validProviders(controls.approvedProviders) || !controls.approvedProviders.includes(provider)
      || !policy.approvedProviders.includes(provider)) {
    return decision("static-only", "provider-not-approved");
  }
  return decision("ai-eligible", "policy-approved", true);
}

module.exports = { evaluateAiPolicy };
