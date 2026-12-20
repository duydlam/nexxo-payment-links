<!-- nexxo-fp: efb52b43 -->

# Payment Links local review after PR 3

Codex / GPT-6 coordinated three parallel GPT-6 Luna high agents for HTTP admission, checkout timing and worker recovery. The agents reached their usage limits. The lead completed integration, regression fixes, tests, documentation and evidence. Scope was P1–P3 on codex/payment-boundary-audit from 9fc7547. No production changes or publication.

## Files changed

- README.md
- agent-log/20261220-055901-payment-boundary-audit.md
- apps/api/src/app/app.module.ts
- apps/api/src/main.ts
- apps/api/src/merchant/merchant.service.ts
- apps/api/src/payment/payment-admission-pool.ts
- apps/api/src/payment/payment-admission.integration.spec.ts
- apps/api/src/payment/payment-admission.middleware.ts
- apps/api/src/payment/payment.controller.ts
- apps/api/src/payment/payment.service.ts
- apps/api/src/payment/worker-crash.integration.spec.ts
- apps/api/tests/http.mjs
- apps/api/tests/worker-crash.fixture.cjs
- apps/web/src/app/checkout-time.spec.tsx
- apps/web/src/app/checkout.tsx
- apps/web/src/app/edge-cases.spec.tsx
- docs/ACCEPTANCE.md
- evidence/payment-boundary/01-invoice.png
- evidence/payment-boundary/02-fast-clock.png
- evidence/payment-boundary/03-pending.png
- evidence/payment-boundary/04-retry.png
- evidence/payment-boundary/05-mobile.png
- evidence/payment-boundary/06-paid.png
- evidence/payment-boundary/07-merchant.png
- evidence/payment-boundary/08-matrix.png
- evidence/payment-boundary/09-slow-clock.png
- evidence/payment-boundary/10-fast-clock.png
- evidence/payment-boundary/11-idle-expired.png
- evidence/payment-boundary/12-pending-after-expiry.png
- evidence/payment-boundary/13-paid-after-expiry.png
- evidence/payment-boundary/14-zero.png
- evidence/payment-boundary/15-reconciliation.png
- evidence/payment-boundary/16-cancelled.png
- evidence/payment-boundary/17-isolation.png
- evidence/payment-boundary/18-invalid.png
- implementation-plan.md
- solution.md

## Checks

- Nx lint, typecheck, build and test without cache. Vite reported a chunk size warning. Formatting and whitespace checks included new source files.
- Real PostgreSQL and Redis coverage run passed 142 API and 59 web tests. Two Docker HTTP checks passed. Regression cases cover pre-body admission, expiry versus rollback, lease takeover after SIGKILL at two boundaries and browser time skew.
- [Chrome evidence and coverage](../docs/ACCEPTANCE.md#local-boundary-review) include 16 combinations with eight retries, manual refresh, expiry, mobile, authorization and reconciliation. Isolated Compose services used loopback web port 14200 and API port 13000. The two seed and cleanup cycles preserved unrelated fixtures. After API and worker restart the batch still had 16 paid invoices, 24 attempts, 24 mock charges and 24 processed receipts.
- Reviewed [checklist](../implementation-plan.md) against the prior audit. All 45 criteria are mapped. T29 and T30 refer to release 9fc7547 only.
