<!-- nexxo-fp: d18b2c1c -->

# Merchant authentication and API

Tool and model: Codex / gpt-6-luna high

Task: Implement merchant authentication, invoice management, public invoice lookup, read-only reconciliation and the manual local seed.

Files changed

- apps/api/src/auth/auth.controller.ts
- apps/api/src/auth/auth.dto.ts
- apps/api/src/auth/auth.module.ts
- apps/api/src/auth/auth.service.ts
- apps/api/src/auth/auth.service.spec.ts
- apps/api/src/auth/auth.types.ts
- apps/api/src/auth/jwt-auth.guard.ts
- apps/api/src/auth/jwt-auth.guard.spec.ts
- apps/api/src/redis/redis.service.ts
- apps/api/src/merchant/merchant.controller.ts
- apps/api/src/merchant/merchant.dto.ts
- apps/api/src/merchant/merchant.module.ts
- apps/api/src/merchant/merchant.service.ts
- apps/api/src/merchant/merchant.service.spec.ts
- apps/api/src/merchant/merchant.types.ts
- apps/api/src/merchant/public-token.ts
- apps/api/src/merchant/seed.ts

Checks

- TypeScript app compilation with no emit passed.
- ESLint passed for authentication, merchant and Redis files.
- Targeted integration run passed 22 tests across 3 files using disposable PostgreSQL and Redis. Coverage includes session revocation, concurrent creation, ownership, amount limits, cancellation against payment and seed cleanup.
