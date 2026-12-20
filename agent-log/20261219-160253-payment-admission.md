<!-- nexxo-fp: 2bbcdfc1 -->

# Payment admission and expiry

Tool and model — Codex / GPT-6

## Task

Address AC-32 admission before ordinary database pool waits, including concurrent expiry and replay across replicas.

## Changes

- `apps/api/src/main.ts` records the HTTP arrival time before body parsing and prepares the admission pool for API processes.
- `apps/api/src/payment/payment-admission-pool.ts` provides four pre-opened connections and immediately returns a retryable 503 when admission capacity is exhausted.
- `apps/api/src/payment/payment.controller.ts`, `payment.module.ts`, and the charge section of `payment.service.ts` pass the arrival time and use the independent charge transaction. Its intake lock remains held until commit or rollback.
- `apps/api/src/payment/payment-admission.integration.spec.ts` covers a saturated ordinary pool, a second replica sweeping at expiry, replay at expiry plus 1 ms after an original at expiry minus 1 ms, and admission capacity.

## Verification

- PostgreSQL integration tests passed 3/3, including commit and rollback, attempt and Outbox counts, and retry audit counts. The first run could not create the test database because the test volume was full. The rerun passed after space was made available.
- API TypeScript check and ESLint for the admission files passed.

## Limits

The HTTP timestamp assumes synchronized UTC clocks. Admission is linearized when PostgreSQL acquires the intake lock. Expiry can win between HTTP arrival and that lock, including during body parsing or a connection failure. Excess capacity is rejected before admission and can be retried using the original key.
