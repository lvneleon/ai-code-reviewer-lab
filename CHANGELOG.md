# Changelog

## Unreleased

- Add an off-by-default T04C Groq pilot with a single-attempt bound and mocked transport tests.

- Add T04A simulation for consent, privacy, quota, timeout, retry, and response validation without provider calls.

- Add T03 static-only review of synthetic PR diffs with blocking findings and a local check payload.

- Add the T02 fail-closed AI policy gate with pinned policy integrity, consent, provider allowlists, and global and per-project stops.

- Add the T01 deterministic benchmark with four versioned synthetic cases.
- Keep expected findings separate and fail the run on a mismatch.
- Verify repeatability and fail-closed handling without external services.
