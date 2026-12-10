# T02: AI policy gate

Run `node --test benchmark.test.cjs policy-gate.test.cjs` from the repo root.
No secrets, network requests, or providers are used by the tests.

`evaluateAiPolicy(request)` receives the exact UTF-8 policy text, a pinned
SHA-256 digest, the target project ID and provider, and trusted runtime
controls. Policy schema v1 defines `projectId`, `aiProcessing` and
`approvedProviders`. The digest is over the original text, including
whitespace. The caller must supply the digest and runtime controls from a
trusted source independent of PR inputs; a digest supplied alongside content
by the same untrusted party is not authorization. T02 does not implement that
trusted storage or transport.

Only `aiAllowed: true` is eligible to proceed to a future adapter. The
global and target-project kill switches must both be explicitly off;
security, privacy, and cost checks must explicitly clear; and both project
and global provider allowlists must include the provider. The result grants
eligibility only; it does not call a provider.

`static-only` permits work that does not invoke AI. `incomplete` means the
policy or request could not be verified and must not be reported as a passing
review. No provider fallback is selected here.
