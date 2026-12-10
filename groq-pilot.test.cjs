"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { createGroqPilot } = require("./groq-pilot.cjs");
const { reviewStatic } = require("./static-review.cjs");
const input = structuredClone(require("./pr-blocking.json"));
input.files[0].patch = input.files[0].patch.replace(" stable=value", " verbose=off");
const fakeKey = "example-placeholder-not-a-key";
const live = () => ({ checkedAtMs: Date.now(), projectBindingVerified: true, zdrEnabled: true,
  plan: "free", quota: "safe", oneRequestApproved: true });

function policy(consent = "allowed") {
  const policyText = JSON.stringify({ schemaVersion: 1, projectId: "synthetic",
    aiProcessing: consent, approvedProviders: ["groq"] });
  return { projectId: "synthetic", provider: "groq", policyText,
    expectedSha256: createHash("sha256").update(policyText).digest("hex"),
    controls: { globalDisabled: false, projectDisabledById: { synthetic: false }, securityCleared: true,
      privacyCleared: true, costCleared: true, approvedProviders: ["groq"] } };
}

const good = () => ({ model: "openai/gpt-oss-20b", choices: [{ finish_reason: "stop",
  message: { content: '{"action":"check-configuration"}' } }], usage: { total_tokens: 10 } });

test("default path is disabled; an injected transport is not called", async () => {
  let calls = 0;
  const run = createGroqPilot({ fetchImpl: () => { calls++; } });
  assert.equal((await run(input, policy(), live(), fakeKey)).ai.reason, "disabled");
  assert.equal(calls, 0);
});

test("unsafe controls, stale evidence, invalid key, denied consent and out-of-scope diff never call transport", async () => {
  let calls = 0;
  const run = createGroqPilot({ enabled: true, fetchImpl: () => { calls++; } });
  for (const unsafe of [{ quota: "unknown" }, { plan: "developer" }, { zdrEnabled: false },
    { projectBindingVerified: false }, { oneRequestApproved: false }, { checkedAtMs: Date.now() - 16 * 60_000 }]) {
    assert.equal((await run(input, policy(), { ...live(), ...unsafe }, fakeKey)).ai.requestCount, 0);
  }
  assert.equal((await run(input, policy("denied"), live(), fakeKey)).ai.reason, "policy-denied");
  assert.equal((await run(input, policy(), live(), undefined)).ai.requestCount, 0);
  const unsafe = structuredClone(input);
  unsafe.files[0].patch = unsafe.files[0].patch.replace(" verbose=off", " token=example-private-placeholder");
  assert.equal((await run(unsafe, policy(), live(), fakeKey)).ai.reason, "synthetic-only");
  assert.equal(calls, 0);
});

test("one mock request pins endpoint, model and schema; never sends a raw diff", async () => {
  let calls = 0;
  const run = createGroqPilot({ enabled: true, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(options.redirect, "error");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "openai/gpt-oss-20b");
    assert.equal(body.response_format.json_schema.strict, true);
    assert.equal(body.max_completion_tokens, 256);
    assert.doesNotMatch(options.body, /audit=off|validation=off|review-guard.conf/);
    return Response.json(good());
  } });
  const results = await Promise.all([run(input, policy(), live(), fakeKey), run(input, policy(), live(), fakeKey)]);
  assert.equal(calls, 1);
  assert.deepEqual(results[0].ai.suggestion, { ruleId: "audit-disabled", action: "check-configuration" });
  assert.deepEqual(results[0].staticReport, reviewStatic(input));
  assert.equal(results[1].ai.reason, "pilot-already-used");
});

test("429, invalid output, wrong model and oversized body never override static results", async () => {
  for (const [reply, reason] of [
    [new Response("placeholder", { status: 429 }), "rate-limited"],
    [Response.json({ ...good(), model: "wrong-model" }), "invalid-response"],
    [Response.json({ ...good(), choices: [{ finish_reason: "stop", message: { content: '{"action":"unknown"}' } }] }), "invalid-response"],
    [new Response("A".repeat(33000)), "invalid-response"]
  ]) {
    let calls = 0;
    const run = createGroqPilot({ enabled: true, fetchImpl: async () => { calls++; return reply; } });
    const out = await run(input, policy(), live(), fakeKey);
    assert.equal(out.ai.reason, reason);
    assert.equal(out.ai.requestCount, 1);
    assert.equal(calls, 1);
    assert.deepEqual(out.staticReport, reviewStatic(input));
  }
});

test("timeout aborts transport without retry", async () => {
  let aborted = false;
  const run = createGroqPilot({ enabled: true, timeoutMs: 15, fetchImpl: (_url, options) =>
    new Promise(resolve => options.signal.addEventListener("abort", () => {
      aborted = true;
      resolve(Response.json(good()));
    }, { once: true })) });
  const out = await run(input, policy(), live(), fakeKey);
  assert.equal(aborted, true);
  assert.equal(out.ai.reason, "timeout");
  assert.equal(out.ai.requestCount, 1);
  assert.deepEqual(out.staticReport, reviewStatic(input));
});
