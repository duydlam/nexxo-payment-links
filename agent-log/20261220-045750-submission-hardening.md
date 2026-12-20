<!-- nexxo-fp: c3775e0b -->

# Submission review and local verification

Codex / GPT-6 with three GPT-6 Luna agents at high reasoning effort.

The user requested parallel fixes for the submission audit, broader regression coverage, refreshed documentation, Chrome proof and an unmerged PR targeting main.

- Reviewed the admission, validation and recovery changes in apps/api/src and extended the merchant and admission integration tests. Extended apps/api/tests/http.mjs and apps/web/src/app/edge-cases.spec.tsx.
- Reproduced a stale Nginx upstream after restarting API and worker. Updated the web Dockerfile, Nginx template, both Compose profiles and the shared GitHub Actions smoke check used by CI and release.
- Updated README, docs/ACCEPTANCE.md, docs/RELEASE_SECRETS.md, implementation-plan.md and solution.md. Added the reviewed screenshots in evidence/payment-links/review-*.png, this task record and the pending task logs. Preserved previous logs unchanged. The README discloses the earlier fingerprint discrepancy.
- Ran Nx lint, typecheck, test and build without task cache. Ran the separate real PostgreSQL and Redis suite with coverage, 135 API and 49 web tests passed. Ran actionlint, Prettier, two container HTTP tests and a proxied health check after restart. Validated Nginx startup with the default service option.
- Checked Chrome 159 headless via CDP with temporary profiles. Verified all eight fresh successes plus eight failures with switched-method retries. Repeated all eight failures with two tabs before retry. Verified manual refresh, offline and interrupted requests, 503, timeout, expiry, account switching, clipboard fallback, logout, merchant isolation and seed cleanup. Compared DB counts and reviewed the screenshots. See the acceptance document for evidence and limits.
- Local Docker ran out of disk space during testing. Removed reclaimable Nx build cache and the temporary test stacks. No production changes. Deployment and the next production check require a later merge.
