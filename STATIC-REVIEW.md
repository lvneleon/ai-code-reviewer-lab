# T03: Static-only pull request review

Run `node --test benchmark.test.cjs policy-gate.test.cjs static-review.test.cjs`.
Use `node static-review.cjs pr-clean.json` for the local end-to-end example.

The CLI reads synthetic normalized PR metadata and per-file unified hunks.
The input specifies the repository, PR number, exact head SHA, changed-file
count, and whether the diff is complete. It reads no paths from the diff,
runs no reviewed code, has no network transport, and writes no source.

The first deterministic rules cover only the lab's `review-guard.conf`
directives. This is not a general code or security scan. The result contains
severity-labeled findings with verified new-side line positions and a
GitHub Check Run-shaped payload. Critical and High findings block; Low
findings are notices. The payload carries at most 50 annotations and the
JSON retains all findings. Incomplete input cannot pass; missing GitHub
pages or omitted patches must be marked incomplete by a future adapter.

CLI exit codes: 0 passed, 1 blocking findings, 2 incomplete/invalid input.
The payload is generated and tested locally, not sent to GitHub Checks.
Remote fetch, check publication, branch protection, and AI are not part of
this milestone.
