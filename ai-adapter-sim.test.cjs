"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { simulateAiReview } = require("./ai-adapter-sim.cjs");
const { reviewStatic } = require("./static-review.cjs");
const fixture = structuredClone(require("./pr-blocking.json"));
fixture.files[0].patch = fixture.files[0].patch.replace(" stable=value", " verbose=off");

function policy(consent = "allowed", runtimeOverrides = {}) {
  const policyText = JSON.stringify({ schemaVersion: 1, projectId: "synthetic", aiProcessing: consent === "missing" ? undefined : consent,
    approvedProviders: ["groq"] });
  return { projectId: "synthetic", provider: "groq", policyText,
    expectedSha256: createHash("sha256").update(policyText).digest("hex"),
    controls: { globalDisabled: false, projectDisabledById: { synthetic: false }, approvedProviders: ["groq"],
      securityCleared: true, privacyCleared: true, costCleared: true, ...runtimeOverrides } };
}
const runtime = { mode: "mock", model: "groq-simulation-v1", zdrVerified: true, quota: "safe",
  zeroCost: true, attemptBudget: 2, timeoutMs: 300 };
const response = { status: "ok", suggestions: [{ ruleId: "audit-disabled", action: "check-configuration" }] };

test("only normalized rule identifiers reach the mock; static conclusion does not change", async () => {
  let calls = 0;
  const out = await simulateAiReview(fixture, policy(), runtime, async payload => {
    calls++;
    assert.deepEqual(payload, { model: "groq-simulation-v1", ruleIds: ["audit-disabled", "validation-disabled"] });
    return response;
  });
  assert.equal(calls, 1);
  assert.equal(out.simulation.status, "completed");
  assert.deepEqual(out.simulation.suggestions, response.suggestions);
  assert.deepEqual(out.staticReport, reviewStatic(fixture));
  assert.equal(out.staticReport.check.conclusion, "failure");
});

test("missing consent, global stop, unknown quota, unverified ZDR and paid route cause zero transport calls", async () => {
  let calls = 0;
  const mock = () => { calls++; return response; };
  for (const [p, r] of [[policy("missing"), runtime], [policy("denied"), runtime],
    [policy("allowed", { globalDisabled: true }), runtime],
    [policy(), { ...runtime, quota: "unknown" }], [policy(), { ...runtime, zdrVerified: false }],
    [policy(), { ...runtime, zeroCost: false }], [policy(), { ...runtime, mode: "live" }],
    [policy(), { ...runtime, model: "another-model" }]]) {
    assert.equal((await simulateAiReview(fixture, p, r, mock)).simulation.attempts, 0);
  }
  assert.equal(calls, 0);
});

test("non-allowlisted fixture text never reaches the mock", async () => {
  const input = structuredClone(fixture);
  input.files[0].patch = "@@ -1 +1 @@\n-audit=on\n+token=synthetic-placeholder\n";
  let called = false;
  const out = await simulateAiReview(input, policy(), runtime, () => { called = true; });
  assert.equal(called, false);
  assert.equal(out.simulation.reason, "unapproved-synthetic-input");
});

test("only a known pre-send transient error permits one retry within budget", async () => {
  let calls = 0;
  const mock = () => { calls++; return calls === 1 ? { status: "transient-before-send" } : response; };
  assert.equal((await simulateAiReview(fixture, policy(), runtime, mock)).simulation.status, "completed");
  assert.equal(calls, 2);
  const transient = () => ({ status: "transient-before-send" });
  assert.equal((await simulateAiReview(fixture, policy(), runtime, transient)).simulation.attempts, 2);
  assert.equal((await simulateAiReview(fixture, policy(), { ...runtime, attemptBudget: 1 }, transient)).simulation.attempts, 1);
});

test("timeout aborts once; transport errors do not leak or retry", async () => {
  let aborted = false;
  const out = await simulateAiReview(fixture, policy(), { ...runtime, timeoutMs: 15 },
    (_payload, { signal }) => new Promise(resolve => signal.addEventListener("abort", () => {
      aborted = true; resolve(response);
    }, { once: true })));
  assert.equal(aborted, true);
  assert.equal(out.simulation.reason, "timeout");
  assert.equal(out.simulation.attempts, 1);
  const error = await simulateAiReview(fixture, policy(), runtime, () => { throw new Error("synthetic-private-text"); });
  assert.equal(error.simulation.attempts, 1);
  assert.doesNotMatch(JSON.stringify(error), /synthetic-private-text/);
  assert.deepEqual(error.staticReport, reviewStatic(fixture));
});

test("malformed output is discarded and cannot alter the static report", async () => {
  for (const raw of [{ ...response, extra: "synthetic-raw-output" },
    { status: "ok", suggestions: [{ ruleId: "unknown-rule", action: "no-action" }] },
    { status: "ok", suggestions: [{ ruleId: "audit-disabled", action: "synthetic-raw-output" }] }]) {
    const out = await simulateAiReview(fixture, policy(), runtime, () => raw);
    assert.equal(out.simulation.reason, "invalid-response");
    assert.deepEqual(out.simulation.suggestions, []);
    assert.doesNotMatch(JSON.stringify(out), /synthetic-raw-output/);
    assert.deepEqual(out.staticReport, reviewStatic(fixture));
  }
});
