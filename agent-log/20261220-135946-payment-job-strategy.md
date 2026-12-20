<!-- nexxo-fp: 79fe41fe -->

# Payment job strategies

Codex / GPT-6. Split the payment module by responsibility and group job strategies and their Nest factory in payment/strategy. Provider delivery and timeout use different strategies and share one transactional settlement path. The four mock methods use the same provider.

Verified with uncached Nx lint, typecheck, build and test. Coverage passed with 171 API tests across 24 files and 73 web tests. Both HTTP checks passed. Local Chrome tested sign-in, creation, copying, pending, retry and all 16 currency, method and outcome combinations. PostgreSQL confirmed 16 distinct cases with 8 successful and 8 failed attempts. Seed and cleanup ran twice. Used fresh builds mounted into local runtime images.

## Changed files

- `README.md`
- `agent-log/20261220-135946-payment-job-strategy.md`
- `apps/api/src/invoice/invoice-cancellation.service.ts`
- `apps/api/src/main.ts`
- `apps/api/src/payment/admission/payment-admission-pool.ts`
- `apps/api/src/payment/admission/payment-admission.middleware.ts`
- `apps/api/src/payment/admission/payment-admission.repository.ts`
- `apps/api/src/payment/admission/payment-admission.service.ts`
- `apps/api/src/payment/admission/payment-admission.transaction.ts`
- `apps/api/src/payment/admission/rejection-audit.ts`
- `apps/api/src/payment/mock-provider.repository.ts`
- `apps/api/src/payment/mock-provider.service.ts`
- `apps/api/src/payment/payment-admission-pool.ts`
- `apps/api/src/payment/payment-admission.middleware.ts`
- `apps/api/src/payment/payment-admission.repository.ts`
- `apps/api/src/payment/payment-admission.service.ts`
- `apps/api/src/payment/payment-admission.transaction.ts`
- `apps/api/src/payment/payment-settlement.service.ts`
- `apps/api/src/payment/payment.controller.ts`
- `apps/api/src/payment/payment.module.ts`
- `apps/api/src/payment/payment.service.ts`
- `apps/api/src/payment/provider-delivery.service.ts`
- `apps/api/src/payment/provider/mock-provider.repository.ts`
- `apps/api/src/payment/provider/mock-provider.service.ts`
- `apps/api/src/payment/receipt-classification.util.ts`
- `apps/api/src/payment/receipt-processing.ts`
- `apps/api/src/payment/rejection-audit.ts`
- `apps/api/src/payment/settlement-decision.util.ts`
- `apps/api/src/payment/settlement.repository.ts`
- `apps/api/src/payment/settlement/payment-settlement.service.ts`
- `apps/api/src/payment/settlement/receipt-classification.util.ts`
- `apps/api/src/payment/settlement/receipt-processing.ts`
- `apps/api/src/payment/settlement/settlement-decision.util.ts`
- `apps/api/src/payment/settlement/settlement-transition.ts`
- `apps/api/src/payment/settlement/settlement.repository.ts`
- `apps/api/src/payment/settlement/settlement.types.ts`
- `apps/api/src/payment/strategy/mock-provider-result.strategy.ts`
- `apps/api/src/payment/strategy/payment-job-strategy.factory.ts`
- `apps/api/src/payment/strategy/payment-job.strategy.ts`
- `apps/api/src/payment/strategy/payment-timeout.strategy.ts`
- `apps/api/src/validation.filter.ts`
- `apps/api/tests/boundaries.spec.ts`
- `apps/api/tests/invoice/invoice.service.spec.ts`
- `apps/api/tests/list-refresh.spec.ts`
- `apps/api/tests/outbox/payment-scan.service.spec.ts`
- `apps/api/tests/payment/payment-admission.integration.spec.ts`
- `apps/api/tests/payment/payment-settlement.service.spec.ts`
- `apps/api/tests/payment/payment.integration.spec.ts`
- `apps/api/tests/payment/receipt-classification.util.spec.ts`
- `apps/api/tests/payment/recovery.integration.spec.ts`
- `apps/api/tests/payment/settlement-decision.util.spec.ts`
- `apps/api/tests/payment/strategy/payment-job-strategy.factory.spec.ts`
- `apps/api/tests/payment/worker-crash.integration.spec.ts`
- `apps/api/tests/testing.ts`
- `apps/api/tests/validation.http.integration.spec.ts`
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
- `solution.md`
