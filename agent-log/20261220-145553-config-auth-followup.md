<!-- nexxo-fp: c4bfede4 -->

# Config and auth follow-up

- Tool/model: Codex / GPT-6 Luna high.
- Task: finish startup config, scheduler config/logging and auth transaction consistency; add regression coverage.
- Changed: `apps/api/src/config/payment-settings.ts`, `apps/api/src/app/app.module.ts`, `apps/api/src/main.ts`, `apps/api/src/outbox/payment-scheduler.service.ts`, and tests `apps/api/tests/app/configuration.spec.ts`, `apps/api/tests/auth/auth.service.spec.ts`.
- Startup validates ports, Redis database, JWT TTL and payment/queue numeric settings. Runtime settings can consume ConfigService, and the scheduler/bootstrap now use the loaded service. Registration keeps Redis session creation inside the DB transaction and deletes the session if transaction commit fails; Redis/JWT failures roll back the account, so failed registration does not leave a created account without a usable session.
- Checks: focused Vitest command passed (configuration tests plus auth non-integration tests; integration cases were skipped by the default test setup). Typecheck remains blocked by errors in concurrently changed settlement/testing files and an Nx declaration output mismatch.
- No sensitive files opened; no stage or commit performed.
