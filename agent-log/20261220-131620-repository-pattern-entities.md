<!-- nexxo-fp: 99a5f976 -->

# Repository pattern entities

- Tool and model: Codex / GPT-6 Luna
- Task: Add merchant and invoice TypeORM entity registration for invoice, merchant identity, reconciliation read, and auth refactor work while preserving direct constructor compatibility.
- Files changed: `apps/api/src/merchant/entities/merchant.entity.ts`, `apps/api/src/merchant/entities/invoice.entity.ts`, `apps/api/src/auth/auth.module.ts`, `apps/api/src/merchant/merchant.module.ts`.
- Checks: `npx nx run api:typecheck --skip-nx-cache` passed. Confirmed validation HTTP integration test constructs services directly and needs no module DI changes.
