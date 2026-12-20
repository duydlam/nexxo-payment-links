<!-- nexxo-fp: 8ec5c2f1 -->

# TypeORM queries and field selection

Codex / GPT-6. Prefer TypeORM, restrict projections and use arrow functions for repository operations. Defined explicit selects and narrowed returning clauses in the API and tests. Preserved database-specific statements for leases, locking, server time, rejection audits and worker sweeps. Updated the recovery clock fixture to intercept QueryRunner so generated and manual statements see the same clock.

No wildcard selects or returning clauses were found in the API source or tests. Runtime direct query calls decreased from 41 to 12 excluding the schema and local seed. Ran uncached Nx lint, typecheck, tests and builds. Coverage passed for 174 API tests including projection tests and 73 web tests. Both HTTP checks passed. Tested local Chrome retry, login and 16 payment combinations using fresh builds mounted in existing runtime images. PostgreSQL confirmed 16 distinct outcomes. Seed and cleanup each ran twice and preserved 20 unrelated invoices.

## Changed paths

- `agent-log/20261220-141343-typeorm-projections.md`
- `apps/api/src/app/app.module.ts`
- `apps/api/src/audit/audit.entity.ts`
- `apps/api/src/audit/audit.repository.ts`
- `apps/api/src/invoice/invoice-cancellation.service.ts`
- `apps/api/src/invoice/invoice.repository.ts`
- `apps/api/src/invoice/invoice.service.ts`
- `apps/api/src/merchant/entities/merchant.entity.ts`
- `apps/api/src/merchant/repositories/merchant.repository.ts`
- `apps/api/src/outbox/outbox.repository.ts`
- `apps/api/src/payment/admission/payment-admission.repository.ts`
- `apps/api/src/payment/entities/index.ts`
- `apps/api/src/payment/payment.repository.ts`
- `apps/api/src/payment/provider/mock-provider.repository.ts`
- `apps/api/src/payment/settlement/payment-settlement.service.ts`
- `apps/api/src/payment/settlement/receipt-processing.ts`
- `apps/api/src/payment/settlement/settlement-transition.ts`
- `apps/api/src/payment/settlement/settlement.repository.ts`
- `apps/api/src/payment/settlement/settlement.types.ts`
- `apps/api/src/persistence/database-time.ts`
- `apps/api/src/persistence/request-key.entity.ts`
- `apps/api/src/persistence/request-key.repository.ts`
- `apps/api/src/persistence/transaction-lock.ts`
- `apps/api/src/reconciliation/reconciliation.repository.ts`
- `apps/api/tests/boundaries.spec.ts`
- `apps/api/tests/invoice/invoice.repository.spec.ts`
- `apps/api/tests/outbox/payment-scan.service.spec.ts`
- `apps/api/tests/payment/payment-settlement.service.spec.ts`
- `apps/api/tests/payment/payment.integration.spec.ts`
- `apps/api/tests/payment/recovery.integration.spec.ts`
- `apps/api/tests/payment/strategy/payment-job-strategy.factory.spec.ts`
- `apps/api/tests/payment/worker-crash.integration.spec.ts`
- `apps/api/tests/persistence/projections.integration.spec.ts`
- `apps/api/tests/schema.spec.ts`
- `apps/api/tests/testing.ts`
- `apps/api/tests/worker-crash.fixture.cjs`
- `docs/ACCEPTANCE.md`
- `evidence/module-refactor/02-invoice.png`
- `evidence/module-refactor/03-checkout.png`
- `evidence/module-refactor/04-pending.png`
- `evidence/module-refactor/05-retry-qr.png`
- `evidence/module-refactor/06-paid.png`
- `evidence/module-refactor/07-merchant-paid.png`
- `evidence/module-refactor/08-mobile-wallet.png`
- `evidence/module-refactor/09-mobile-paid.png`
