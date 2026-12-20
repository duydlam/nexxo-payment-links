<!-- nexxo-fp: a30ac2e5 -->

- Tool and model: Codex / GPT-6 Luna high
- Task: Clean auth and Redis constants, identity validation, session key handling and focused tests while preserving constructor compatibility.
- Files changed: `apps/api/src/auth/auth.constants.ts`, `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/auth.types.ts`, `apps/api/src/auth/jwt-auth.guard.ts`, `apps/api/src/auth/jwt-auth.guard.spec.ts`, `apps/api/src/redis/redis.constants.ts`, `apps/api/src/redis/redis-options.ts`, `apps/api/src/redis/redis.service.ts`.
- Checks: focused Vitest auth specs passed (21 passed, 5 integration tests skipped). TypeScript check reports errors only in concurrent payment files: missing `PaymentAdmission` export in `payment-admission.middleware.ts` and a not-all-paths-return error in `payment-admission.service.ts`.
