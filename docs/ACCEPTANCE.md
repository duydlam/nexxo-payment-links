<!-- nexxo-fp: ed862814 -->

# Payment Links verification

Local evidence for the [45 acceptance criteria](../requirements.md#L151). The checkout is simulated. All amounts, identities and references in the screenshots are test data. The [implementation checklist](../implementation-plan.md) keeps the PR, deployment and production review separate.

## What ran

| Evaluation                                         | Observed result                                                                                                                                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend Vitest with real PostgreSQL and Redis      | 107 passed in 13 files. V8 reported 82.98% statements, 78.66% branches, 82.64% functions and 85.48% lines.                                                                                       |
| React component and money tests                    | 43 passed in 4 files. V8 reported 81.60% statements, 77.19% branches, 76.61% functions and 83.75% lines.                                                                                         |
| Docker Compose with a fresh database               | One migration, zero invoices and zero merchants. Web through Nginx reported healthy DB and Redis. The HTTP test passed without seed. Three paid invoices remained across API and worker restart. |
| Production Compose profile on loopback             | Synthetic runtime values. Both images built. Nginx readiness and the HTTP test passed. The seed command failed as intended.                                                                      |
| Worker still running while API stopped             | Stop API 3 seconds after acceptance for 32 seconds. Invoice paid, one charge, zero late successes.                                                                                               |
| Worker stopped for 33 seconds starting at second 2 | On restart, one charge, attempt failed, invoice unpaid, one Late Success.                                                                                                                        |
| Redis stopped for the same interval                | On reconnect, one charge, attempt failed, invoice unpaid, one Late Success.                                                                                                                      |
| Local seed and cleanup                             | Repeated seed kept two rows. Two cleanups left zero. Reseed restored two. Final cleanup left zero while all three unrelated Chrome invoices remained.                                            |
| Independent queue consumers                        | Two BullMQ consumers registered one scheduler and held different ticks concurrently. A separate locked row was skipped.                                                                          |
| K3s preparation                                    | Bash syntax and invalid-tag rejection checked locally. No release or production migration was run from this branch.                                                                              |

## Audit regression checks

The original measurement only counted imported files. Both CI and release now include all application TypeScript and TSX, excluding tests, declarations and test helpers. On the same basis, API line coverage rose from 80.17% to 85.48% and web from 71.39% to 83.75%. Reconciliation reached 94.11%, invoice management 75.19%, web API helpers 72.97% and the validation filter 100%. The separate Docker HTTP checks are outside these percentages.

Run `pnpm test:coverage` with the [isolated test services](../README.md#development-and-checks) running. The minimums apply to each project separately. With local Compose up, run `node --test apps/api/tests/http.mjs` to check both the HTTP workflow and Nginx routing.

| Check                        | Local observation                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-22 · concurrent tabs      | Two Chrome tabs submitted different commands for Studio booking. The [second tab](../evidence/payment-links/audit-conflict.png) showed pending with only manual refresh. The database recorded one pending rejection, one attempt and one charge. Both views reached paid.                                                                                     |
| AC-19 · lost response        | A 28-second PostgreSQL row lock on Design review outlasted the 15-second HTTP timeout. The [resend prompt](../evidence/payment-links/audit-timeout.png) disappeared on [manual refresh](../evidence/payment-links/audit-resolved.png) after the worker settled. One attempt and one charge.                                                                    |
| AC-28 · malformed URLs       | Chrome showed the [generic error](../evidence/payment-links/audit-invalid.png) for a malformed PNG path. HTTP checks also covered JS and CSS suffixes and a missing static asset.                                                                                                                                                                              |
| AC-40–42 · terminal receipts | Injected two synthetic receipts after settlement into the disposable database, without calling recovery directly. The running worker audited one duplicate, flagged one Potential Duplicate Payment and left zero unprocessed receipts. [Scan tests](../apps/api/src/scan.spec.ts) cover the reverse outcome, concurrent scans, retry and repeated deliveries. |
| AC-43 · cleanup              | [Chrome after reseeding](../evidence/payment-links/audit-recon.png) displayed both read-only rows. In a second cleanup cycle the independent reconciliation above survived. Counts were 1, 1, 3, 1 after clean, clean, seed, clean.                                                                                                                            |
| Registration                 | On the isolated stack with Redis stopped, registration returned HTTP 500 and persisted zero accounts for the test address. After restart, the same email returned HTTP 201 and one account.                                                                                                                                                                    |
| Merchant list                | [A PostgreSQL test](../apps/api/src/list-refresh.spec.ts) verifies that a pending invoice with no receipt or timeout needs no individual refresh transaction. Expired invoices, stored receipts and timeouts still trigger refresh.                                                                                                                            |

The following original Chrome and outage observations predate this follow-up. The follow-up repeated the targeted regressions above. The test provider normally emits a single response per attempt.

## Manual Chrome observations

In an incognito window a new merchant submitted `1250000.01 VND`. The form explained that VND cannot have fractional units. With `1250000.00` it created a shareable invoice. A second tab opened the copied URL. **Charge Fail** disabled the payment options. Pressing **Làm mới** after processing showed the failure and re-enabled the options. Switching to QR Code and choosing **Charge Success** settled the same invoice. The merchant refreshed, signed out and signed back in. The paid invoice remained in the list.

| PostgreSQL minor units | Method and attempt results                  | Final invoice |
| ---------------------- | ------------------------------------------- | ------------- |
| 1250000 VND            | card failed, QR succeeded                   | paid          |
| 0 USD                  | No attempt                                  | paid          |
| 820000 VND             | No attempt, merchant confirmed cancellation | cancelled     |

A copied link for each terminal state remained readable without charge actions. A malformed link returned the generic message. The new merchant saw an empty reconciliation list. The local seed merchant saw seven columns and two read-only items. The first screenshot review caught three stacked ID cells. A CSS fix restored their table layout.

| View                      | Chrome capture                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Creation and copy         | [Unpaid invoice](../evidence/payment-links/invoices.png)                                                                               |
| Public fields and methods | [Checkout](../evidence/payment-links/checkout.png)                                                                                     |
| Failure and retry         | [Original tab after manual refresh](../evidence/payment-links/failed.png)                                                              |
| Completion                | [Paid on desktop](../evidence/payment-links/paid.png) and [Chrome device emulation at 440 × 956](../evidence/payment-links/mobile.png) |
| Merchant                  | [Paid, zero and cancelled invoices](../evidence/payment-links/merchant.png)                                                            |
| AC-43 fixture             | [Two reconciliation reasons](../evidence/payment-links/reconciliation.png)                                                             |

## Coverage by criterion

| Criteria           | Evidence and limits                                                                                                                                                                                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01, AC-25–27    | [Account and session tests](../apps/api/src/auth/auth.service.spec.ts), [guard tests](../apps/api/src/auth/jwt-auth.guard.spec.ts), [React session cases](../apps/web/src/app/edge-cases.spec.tsx). Concurrent registration, independent sessions, revocation, expiry and account switching. |
| AC-02–03, AC-28    | [Ownership and public data](../apps/api/src/merchant/merchant.service.spec.ts), [HTTP checks](../apps/api/tests/http.mjs), [public Axios checks](../apps/web/src/app/edge-cases.spec.tsx). Compare cross-owner and missing IDs, exact six fields and absence of Bearer on public requests.   |
| AC-04–06, AC-29–31 | [Money conversions](../apps/web/src/app/money.spec.ts), [validation and persistence](../apps/api/src/merchant/merchant.service.spec.ts) and direct HTTP attempts to change amount or currency. Both zero currencies reject charge.                                                           |
| AC-07–10, AC-13    | [Payment integration matrix](../apps/api/src/payment/payment.integration.spec.ts) covers all 16 combinations. [Component tests](../apps/web/src/app/app.spec.tsx) cover refresh and reopening. Chrome exercised card failure and QR success on VND.                                          |
| AC-11–12, AC-35    | [Two lock orders](../apps/api/src/boundaries.spec.ts), [cancel and retry](../apps/api/src/merchant/merchant.service.spec.ts) and [exhausted recovery](../apps/api/src/scan.spec.ts).                                                                                                         |
| AC-14–17, AC-32–34 | [Payment timing](../apps/api/src/payment/payment.integration.spec.ts), [controlled expiry clock](../apps/api/src/boundaries.spec.ts) and [claim recovery](../apps/api/src/scan.spec.ts). Exact deadline, rollback, late responses with B absent, pending or paid, and configuration changes. |
| AC-18–22, AC-36–39 | [Scoped key decisions](../apps/api/src/schema.spec.ts), [concurrent requests](../apps/api/src/payment/payment.integration.spec.ts), [manual retry behavior](../apps/web/src/app/edge-cases.spec.tsx). A failed replay does not undo a newer payment.                                         |
| AC-23, AC-44       | [Audit counts and rejection causes](../apps/api/src/boundaries.spec.ts), [receipt order](../apps/api/src/payment/payment.integration.spec.ts) and [Outbox failure handling](../apps/api/src/scan.spec.ts).                                                                                   |
| AC-40–43           | [Provider classifications](../apps/api/src/payment/payment.integration.spec.ts) use real PostgreSQL transactions. [Seed tests](../apps/api/src/merchant/merchant.service.spec.ts) cover cleanup, repeatability and an existing unmarked account. Seed screenshots demonstrate display only.  |
| AC-24, AC-45       | [README](../README.md), [agent task logs](../agent-log/), [CI](../.github/workflows/ci.yml) and this review. Public self-registration and the post-release smoke check remain pending until release.                                                                                         |

## Review boundary

The matrix records the type of evidence for each criterion. Fault injection, simultaneous requests, browser storage events and every payment-method combination were checked with automated tests. The manual browser pass covered representative flows. It did not reproduce every failure in DevTools. The earlier checkout captures show the interactive form. The final build replaces the method heading with a status heading when payment actions are unavailable.

Before release, confirm the [Waterbase worker prerequisites](RELEASE_SECRETS.md#required-before-the-first-payment-links-rollout), review PR checks, and verify the actual deployed SHA after merge. The public production flow remains unverified for this feature.

## API contract used by the three workstreams

The starting revision `b7e2b83` supplied Nest health checks, a demo JWT and an Axios example. Merchant authentication now uses `POST /api/auth/register` and `POST /api/auth/login`. Each returns a merchant, a session ID and a bearer token. The merchant client attaches the token only to management requests. Public endpoints use a separate client.

For example, `POST /api/invoices` with a unique `Idempotency-Key` and `{"description":"Studio","amount":"123450","currency":"USD"}` creates an unpaid 1,234.50 USD invoice. A payment uses `POST /api/public/{token}/charge` with a separate key and `{"method":"card","outcome":"fail"}`. The result contains a reference, the attempt status and a six-field public invoice. The tab reads `GET /api/public/{token}/attempts/{reference}` on demand. A retry of this command after another attempt pays the invoice returns `status=failed` and `invoice.status=paid`. The page shows only the paid invoice. A changed command with the old key returns HTTP 409. If a response is lost, the client waits for an explicit resend with the original key and body.
