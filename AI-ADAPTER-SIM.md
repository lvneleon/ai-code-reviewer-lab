# T04A: Simulated AI adapter

Run `node --test benchmark.test.cjs policy-gate.test.cjs static-review.test.cjs ai-adapter-sim.test.cjs`.

This milestone has no HTTP client, API key, provider call, or billing. An
injected test function simulates transport. It receives only allowlisted
rule IDs and a synthetic model label. Raw diff text never reaches the
transport. The input is restricted to the lab's synthetic repository,
configuration path and directive vocabulary; this is not an exhaustive
secret scanner for real code.

The T02 policy must grant consent and pass all guards, and the trusted
simulation state must clear zero-cost, quota, and ZDR assertions. These
assertions are synthetic test inputs, not provider attestations. The T03
static report remains authoritative even when the mock fails. The wrapper
returns only the outcome, attempt count and validated enum suggestions;
it does not persist prompts, responses, or errors.

Only a known pre-send transient result can retry, once and within budget.
Timeout aborts the mock and never retries. There is no fallback model.
A live integration requires separate validation of organization data
controls, free-plan limits, an exact model, trusted runtime state, and
approval for the first synthetic-only provider call.
