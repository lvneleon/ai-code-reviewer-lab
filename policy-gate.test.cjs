"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { evaluateAiPolicy } = require("./policy-gate.cjs");

function request({ projectId = "alpha", provider = "synthetic-provider", patch = {}, controlPatch = {} } = {}) {
  const policyText = JSON.stringify({ schemaVersion: 1, projectId, aiProcessing: "allowed",
    approvedProviders: ["synthetic-provider"], ...patch });
  return { projectId, provider, policyText, expectedSha256: createHash("sha256").update(policyText).digest("hex"),
    controls: { globalDisabled: false, projectDisabledById: { alpha: false, beta: false },
      securityCleared: true, privacyCleared: true, costCleared: true,
      approvedProviders: ["synthetic-provider"], ...controlPatch } };
}

const expect = (input, review, reason) => assert.deepEqual(evaluateAiPolicy(input),
  { review, reason, aiAllowed: review === "ai-eligible" });

test("pinned consent and both allowlists permit only the approved provider", () => {
  expect(request(), "ai-eligible", "policy-approved");
  expect(request({ provider: "other" }), "static-only", "provider-not-approved");
  expect(request({ patch: { approvedProviders: [] } }), "static-only", "provider-not-approved");
  expect(request({ controlPatch: { approvedProviders: [] } }), "static-only", "provider-not-approved");
});

test("absent policy or consent denies AI; explicit denial also denies", () => {
  expect({ ...request(), policyText: undefined }, "static-only", "missing-policy");
  for (const aiProcessing of [undefined, "denied"]) {
    expect(request({ patch: { aiProcessing } }), "static-only", "consent-not-granted");
  }
});

test("tampered content or missing/invalid expected digest is incomplete", () => {
  const match = request();
  expect({ ...match, policyText: match.policyText + " " }, "incomplete", "invalid-policy-integrity");
  expect({ ...match, expectedSha256: undefined }, "incomplete", "invalid-policy-integrity");
  expect({ ...match, expectedSha256: "bad" }, "incomplete", "invalid-policy-integrity");
});

test("malformed JSON, unsupported version, cross-project reuse, and malformed allowlists are incomplete", () => {
  expect(request({ patch: { schemaVersion: 2 } }), "incomplete", "invalid-policy");
  expect(request({ patch: { projectId: "beta" } }), "incomplete", "invalid-policy");
  expect(request({ patch: { approvedProviders: "synthetic-provider" } }), "incomplete", "invalid-policy");
  const policyText = "{";
  expect({ ...request(), policyText, expectedSha256: createHash("sha256").update(policyText).digest("hex") },
    "incomplete", "invalid-policy");
});

test("global stop or unknown global state denies every project", () => {
  for (const globalDisabled of [true, undefined, "false"]) {
    for (const projectId of ["alpha", "beta"]) {
      expect(request({ projectId, controlPatch: { globalDisabled } }), "static-only", "global-disabled-or-unknown");
    }
  }
});

test("project stop isolates its project; missing project state denies", () => {
  const controlPatch = { projectDisabledById: { alpha: true, beta: false } };
  expect(request({ controlPatch }), "static-only", "project-disabled-or-unknown");
  expect(request({ projectId: "beta", controlPatch }), "ai-eligible", "policy-approved");
  expect(request({ controlPatch: { projectDisabledById: {} } }), "static-only", "project-disabled-or-unknown");
});

test("project policy cannot override unresolved global security, privacy, or cost", () => {
  for (const flag of ["securityCleared", "privacyCleared", "costCleared"]) {
    expect(request({ patch: { [flag]: true }, controlPatch: { [flag]: undefined } }),
      "static-only", "global-guard-not-cleared");
    expect(request({ controlPatch: { [flag]: false } }), "static-only", "global-guard-not-cleared");
  }
});

test("invalid requests are incomplete", () => {
  expect(undefined, "incomplete", "invalid-request");
  expect(request({ provider: "" }), "incomplete", "invalid-request");
});
