<!-- nexxo-fp: e907db8f -->

# Repository ownership refactor

- Tool and model: Codex / GPT-6 Luna
- Task: Move merchant identity, invoice persistence, and reconciliation reads behind TypeORM repository boundaries while preserving service APIs and business rules.
- Files changed: `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/auth.module.ts`, `apps/api/src/merchant/merchant.module.ts`, `apps/api/src/merchant/merchant.service.ts`, `apps/api/src/merchant/repositories/merchant.repository.ts`, `apps/api/src/merchant/repositories/invoice.repository.ts`, `apps/api/src/merchant/repositories/invoice.repository.spec.ts`, `apps/api/src/reconciliation/reconciliation.repository.ts`.
- Checks: Focused `vitest` repository test passed. API typecheck reached unrelated errors in concurrently edited `payment.service.ts` (unused registrationWait, AttemptRow, ReceiptRow, OutboxRow); no scoped errors reported.
