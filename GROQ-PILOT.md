# T04C: Disabled-by-default Groq pilot

Run `node --test benchmark.test.cjs policy-gate.test.cjs static-review.test.cjs ai-adapter-sim.test.cjs groq-pilot.test.cjs`.
All Groq pilot tests inject a local mock transport. They do not use a real API key.

The exported factory is off unless explicitly enabled by a trusted caller.
It permits one HTTP attempt per factory instance, with timeout, no retries,
no redirects, and no fallback. It pins GPT-OSS 20B and submits only a fixed
instruction plus the first recognized synthetic rule ID. It returns at
most a validated enum suggestion and the provider's token count. Static
findings remain authoritative. The raw diff, prompt response and key are
not persisted or logged by this module.

The caller must supply fresh, trusted project-binding, ZDR, Free Plan,
quota and single-request approval assertions from outside the PR. The module
does not obtain or independently verify those facts or enforce a durable
quota across processes. No CLI, scheduled job, production activation, or
new live smoke test is included. Do not set these assertions from PR text.
