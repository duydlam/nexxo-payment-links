<!-- nexxo-fp: bc4ca67a -->

# Production healthcheck and JWT deployment

- Tool and model: Codex / GPT-6.
- Task: Deploy the Terminus DB/Redis healthcheck and JWT request-context scaffold, then self-check production as requested.
- Files changed: API auth and health modules/tests, app module wiring, frontend UI/tests, local and production env templates, Compose/Docker/Vite configuration, README, release contract, and agent task logs.
- Infrastructure preparation: added a newly generated JWT signing secret and `AUTH_DEMO_ENABLED=false` to the existing K3s runtime Secret by merge patch. The existing DB keys were preserved and secret values were never printed. Updated the server deployment script so API liveness uses `/api/health/live`; readiness and startup continue to check `/api/health`.
- Local verification: Nx format check, lint, 13 API tests, 3 UI tests, typecheck, and build passed. Docker Compose reported all four services healthy. Readiness returned PostgreSQL and Redis `up`; `/api/health/live` returned `ok`; local JWT issue/protected-context flow returned HTTP 200 with only `sub`, `email`, and `role` in the context response.
- Production verification: run the main-branch CI/release workflow and then inspect the live K3s rollout and public API/UI before closing this task.
- Security: no secret values were emitted, committed, or added to task logs. The public demo-token endpoint remains disabled in production.
- Scope: no payment-link business workflow was implemented.
