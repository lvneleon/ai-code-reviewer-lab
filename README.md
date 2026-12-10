# AI Code Reviewer Lab

T01 is a standalone synthetic benchmark harness, not a production reviewer.
Requires an existing Node.js 20+ installation. No dependencies, credentials,
network calls, client source, provider integrations, or GitHub Actions.

    node --test benchmark.test.cjs
    node benchmark.cjs

Fixture pack v1 has one clean case and three seeded data-quality cases:
blank title, duplicate ID, and invalid weight. The analyzer receives only
the parsed input. The benchmark compares findings to the independently
stored expected JSON. It emits a stable JSON report; exit codes are 0 for
match, 1 for mismatch and 2 for invalid/incomplete benchmark input.
