<!-- nexxo-fp: a8c34b41 -->

# Local audit fixes and PR evidence

Codex / GPT-6 coordinated parallel auth, payment and web changes and reviewed the merged workspace for PR #1. The requested scope was to address the local audit, improve tests and verify Chrome before updating the same draft PR. No release or merge.

- Lead changes cover the CI and release workflows, package scripts, both Vitest configurations, Nginx and HTTP checks, list filtering and its integration test, validation HTTP test, removal of the test-only mock charge wrapper, scan recovery accounting and tests, and checkout conflict handling. Agent logs cover the parallel changes. README and docs/ACCEPTANCE.md document tests and the five Chrome captures in evidence/payment-links/audit-*.png.
- Verified with Nx lint, typecheck, build and tests, formatting, 107 backend and 43 web coverage tests, two HTTP checks, a separate Compose stack, repeated seed and cleanup, Redis stop and restart, a late receipt injection into the isolated database, and manual Chrome conflict, timeout, invalid link and reconciliation checks. Reviewed screenshot contents, Git paths and fingerprints.
- Retained logout markers for dormant tabs and kept payment settlement in the existing shared service. The default local stack was rebuilt without removing its volumes. Production was not touched.
