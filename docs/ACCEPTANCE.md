<!-- nexxo-fp: ed862814 -->

# Payment Links verification

Local and released evidence for the [45 acceptance criteria](../requirements.md#L151). The checkout is simulated. All amounts, identities and references in the screenshots are test data. The [implementation checklist](../implementation-plan.md) keeps the PR, deployment and production review separate.

## Module refactor

Checked the [module boundaries](../README.md#module-ownership) with isolated local PostgreSQL and Redis instances. The API, worker and Nginx used fresh Nx builds mounted read-only in existing runtime images. Local Docker disk space was limited. The CI stack check builds the images separately.

| Local gate                         | Passed  | Statements | Branches | Functions | Lines  |
| ---------------------------------- | ------- | ---------- | -------- | --------- | ------ |
| API including database integration | 171/171 | 87.80%     | 79.10%   | 89.96%    | 90.20% |
| Web                                | 73/73   | 85.61%     | 81.11%   | 82.31%    | 88.59% |

- Ran Nx lint, typecheck, test and build for both apps without cache, followed by `pnpm test:coverage` and `node --test apps/api/tests/http.mjs` (2/2). Coverage counts include the unit tests.
- Chrome 159 headless with a temporary profile. Registered a merchant, [created an invoice](../evidence/module-refactor/01-create.png), [copied its link](../evidence/module-refactor/02-invoice.png) and opened [public checkout](../evidence/module-refactor/03-checkout.png) in a separate context.
- Chose card failure, observed [pending](../evidence/module-refactor/04-pending.png), refreshed manually, [retried with QR](../evidence/module-refactor/05-retry-qr.png) and refreshed to [paid](../evidence/module-refactor/06-paid.png). The public flow issued three GETs and two POSTs without merchant authorization. Verified [merchant status](../evidence/module-refactor/07-merchant-paid.png) and persistence after logout and sign-in.
- Created 16 independent invoices through the API. Charged each in Chrome across VND desktop and USD mobile, card, bank, QR and wallet, success and failure. All 16 passed. PostgreSQL showed 16 distinct combinations, one attempt each, with eight succeeded/paid and eight failed/unpaid. See [mobile wallet](../evidence/module-refactor/08-mobile-wallet.png) and [mobile result](../evidence/module-refactor/09-mobile-paid.png).
- Ran seed twice and cleanup twice. Reconciliation counts were 2, 2, 0, 0. The 20 unrelated invoices remained after cleanup.

### API review

Compared with `a291226` using the TypeScript AST under `apps/api/src`, excluding specs, the test harness and schema. Measured method and named function bodies including braces. Eight bodies exceeded 40 lines before the follow-up, zero after. The largest service body went from 101 to 37 lines. Explicit loops went from nine to five. These are review observations, not enforced thresholds.

- [Cancellation](../apps/api/src/invoice/invoice-cancellation.service.ts) and [settlement](../apps/api/src/payment/settlement/payment-settlement.service.ts) release locks before waiting once for admission. The application rechecks state inside a fresh transaction.
- [Payment job strategy tests](../apps/api/tests/payment/strategy/payment-job-strategy.factory.spec.ts) check timeout handling, receipt rollback, takeover and rejection of unknown job kinds.
- [Batch tests](../apps/api/tests/persistence/batch.util.spec.ts) cover concurrency, partial batches, invalid limits and failure. Independent refreshes run in groups of four. Recovery, audit writes on one transaction and receipt ordering remain sequential.
- [Settlement decisions](../apps/api/tests/payment/settlement-decision.util.spec.ts) and [receipt classification](../apps/api/tests/payment/receipt-classification.util.spec.ts) are tested separately from persistence.

## Checkout after a suspended tab

Production PR #4 showed stale charge controls in Chrome's accessibility tree after the tab returned. The server had expired the invoice. That session had no clock telemetry and the capture surface stalled. The following local experiment isolates a reproducible failure mode without attributing every production symptom to it.

Chrome 159.0.8154.108 ran headless through DevTools against a local Docker stack with `PAYMENT_LINK_TTL_MS=6500`. Two contexts loaded the same invoice with fixed device offsets of +24 h and −24 h. Both received `Page.setWebLifecycleState` frozen and then active after the deadline. Chrome emitted visibilitychange, freeze and resume. For the second context only, the test held `performance.now()` at its pre-freeze value to simulate a clock that stops during sleep. A separate request verified the API status. These were controlled browser simulations, not an OS sleep test.

| Case                      | Wall elapsed | Monotonic elapsed | Checkout | Public GET / POST |
| ------------------------- | -----------: | ----------------: | -------- | ----------------- |
| Original, ordinary freeze |      7697 ms |           7697 ms | expired  | 1 / 0             |
| Original, paused clock    |      7698 ms |              0 ms | unpaid   | 1 / 0             |
| Fixed, ordinary freeze    |      7578 ms |           7578 ms | expired  | 1 / 0             |
| Fixed, paused clock       |      7580 ms |              0 ms | expired  | 2 / 0             |

The old timer, focus handler and click guard all read the same stalled clock. Repeating that calculation could leave payment enabled. [Checkout](../apps/web/src/app/checkout.tsx) now compares elapsed times, so a constant device offset cancels out. If the wall clock advances over one second more than the monotonic clock, a return event or a new charge click can trigger one invoice read. The tolerance avoids requests for small differences between clock samples. The server decides the status and supplies a new clock sample. A click triggering validation never submits a charge. Pending and uncertain attempts keep their existing manual controls.

- Original [before freeze](../evidence/checkout-resume/01-original-open.png) and [after expiry](../evidence/checkout-resume/02-original-stale.png) show the same unpaid view.
- Fixed [before freeze](../evidence/checkout-resume/03-before-freeze.png) and [after expiry](../evidence/checkout-resume/04-resumed.png) show the charge controls removed without manual refresh.
- [Offline on return](../evidence/checkout-resume/05-offline.png) blocks new charges until [manual refresh](../evidence/checkout-resume/06-reconnected.png). Three GETs including the failed request, zero POSTs.
- An [early wake](../evidence/checkout-resume/07-still-valid.png) retained the original deadline and expired without polling. [Pending after expiry](../evidence/checkout-resume/08-pending.png) stayed pending until the payer [refreshed to see paid](../evidence/checkout-resume/09-paid.png). Two GETs and one POST in total for that payment.

[Timing suite](../apps/web/src/app/checkout-time.spec.tsx) passed 18 tests, including eight new cases. Seven new tests were run against the original code and failed before the fix. Run `pnpm test:coverage` with the disposable integration services. The local run passed 142 API tests and 67 web tests. Checkout coverage was 95.62% statements, 88.63% branches, 95.65% functions and 96.92% lines. Both Docker HTTP tests passed after restoring the default TTL.

## Released baseline

[Production 9fc7547 · PR #3](https://github.com/duydlam/nexxo-payment-links/pull/3#issuecomment-7881279435) passed [main CI](https://github.com/duydlam/nexxo-payment-links/actions/runs/50584003379) and [release](https://github.com/duydlam/nexxo-payment-links/actions/runs/50584003414). The migration completed and all three pods ran the expected image versions with zero restarts. Chrome desktop covered a new merchant, link sharing, a failed card charge, manual refresh, QR retry and paid status for both parties. The PR includes three payer screenshots and the [27 HTTP checks and cleanup counts](https://github.com/duydlam/nexxo-payment-links/blob/4e41d56602a3598e81823d1fd67f3b23a4e6fada/agent-log/20261220-053417-pr3-production.md). The worker ran one schedule on Redis DB 1 with zero failed jobs. Session revocation was checked through HTTP 401 responses. All nine business tables returned to baseline.

### Earlier release

[Production 24792de](https://github.com/duydlam/nexxo-payment-links/pull/2#issuecomment-7869964753) has three Chrome captures and 29 HTTP checks. Two JWT sessions in Redis DB 1 fell to one and then zero after separate logouts. A single BullMQ schedule ran with zero failed jobs. The worker processed four mock results and skipped four timeouts. Scoped cleanup removed 65 test rows. See the [verification log](../agent-log/20261219-154440-db1-production-verification.md), [release](https://github.com/duydlam/nexxo-payment-links/actions/runs/50504890595) and [CI](https://github.com/duydlam/nexxo-payment-links/actions/runs/50504890636).

## Local boundary review

These checks target local changes after PR #3. Production evidence above applies only to the named commits.

### Automated checks

Run `docker compose -f compose.test.yaml up -d --wait` and `pnpm test:coverage` with disposable integration services. Run `pnpm exec nx run-many -t lint typecheck build test --skip-nx-cache` for the workspace checks. With the local app stack running, use `node --test apps/api/tests/http.mjs` for the HTTP checks.

| Suite                         | Passed          | Statements | Branches | Functions | Lines  |
| ----------------------------- | --------------- | ---------- | -------- | --------- | ------ |
| API with PostgreSQL and Redis | 142 in 16 files | 84.37%     | 80.11%   | 83.11%    | 87.00% |
| Web                           | 59 in 5 files   | 84.66%     | 79.83%   | 79.84%    | 86.66% |

- [Admission tests](../apps/api/tests/payment/payment-admission.integration.spec.ts) exercise partial HTTP bodies, delayed lock registration, abort, read timeout and capacity. When two eligible charges wait past expiry, rolling back A still lets B create one attempt and two Outbox records. A replay of B returns the same attempt. No premature expiry event occurs.
- [Worker tests](../apps/api/tests/payment/worker-crash.integration.spec.ts) kill a [handler process](../apps/api/tests/worker-crash.fixture.cjs) after the durable mock charge and, separately, after receipt commit. A second process takes over after lease expiry. Each run ends paid with one charge, one receipt and one success event. The original claim loses write access. This tests handler recovery locally, without terminating a K3s pod.
- [Checkout tests](../apps/web/src/app/checkout-time.spec.tsx) cover clock skew, exact expiry, missing clock samples, long timers, stale callbacks, manual refresh and resend. Both [HTTP tests](../apps/api/tests/http.mjs) passed against Docker, including the server time header, CORS exposure, cache policy and unchanged public fields.

### Local Chrome evidence

Chrome 159.0.8154.108 ran headless through DevTools on an isolated local Compose project. No Playwright. Screenshots contain synthetic data. The clipboard was intercepted in memory. Click **Làm mới** to retrieve a payment result.

1. [Create invoice](../evidence/payment-boundary/01-invoice.png) → [open checkout](../evidence/payment-boundary/02-fast-clock.png) → [card pending](../evidence/payment-boundary/03-pending.png) → [failure after refresh](../evidence/payment-boundary/04-retry.png). [Reopen on mobile](../evidence/payment-boundary/05-mobile.png) shows no stale error. QR retry succeeds for [payer](../evidence/payment-boundary/06-paid.png) and [merchant](../evidence/payment-boundary/07-merchant.png).
2. [16 paid invoices](../evidence/payment-boundary/08-matrix.png). Create separate invoices for four methods × USD/VND × success/failure. Use Chrome to submit each charge. Reopen each of the eight failures and retry with another method. SQL for this batch before and after restarting API and worker returned 16 paid invoices, 24 attempts, 24 distinct charges, 24 processed receipts and zero reconciliation rows.
3. With `PAYMENT_LINK_TTL_MS=4000`, open the same invoice with client time [24 hours behind](../evidence/payment-boundary/09-slow-clock.png) and [24 hours ahead](../evidence/payment-boundary/10-fast-clock.png). The two views intentionally match. Both reached [expired](../evidence/payment-boundary/11-idle-expired.png) within 14 ms of the deadline in this run, with one GET and zero POSTs per tab before manual refresh. An accepted [pending payment past expiry](../evidence/payment-boundary/12-pending-after-expiry.png) became [paid on refresh](../evidence/payment-boundary/13-paid-after-expiry.png). [Zero USD](../evidence/payment-boundary/14-zero.png) was paid immediately.
4. Restore the default TTL. Run `pnpm seed:local` twice. The [seed merchant](../evidence/payment-boundary/15-reconciliation.png) saw two rows after each run. [Cancelled checkout](../evidence/payment-boundary/16-cancelled.png) offered no charge. [Another merchant](../evidence/payment-boundary/17-isolation.png) saw no reconciliation rows. [Invalid link](../evidence/payment-boundary/18-invalid.png) disclosed no merchant details. Two runs of `pnpm seed:local:clean` each left zero reconciliation rows and 48 non-seed invoices (47 before seeding plus one cancellation test).

## What ran on PR #3

| Evaluation                                         | Observed result                                                                                                                                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend Vitest with real PostgreSQL and Redis      | 135 passed in 15 files. V8 reported 83.81% statements, 80.53% branches, 83.45% functions and 86.21% lines.                                                                                       |
| React component and money tests                    | 49 passed in 4 files. V8 reported 83.08% statements, 77.19% branches, 79.03% functions and 85.35% lines.                                                                                         |
| Docker Compose with a fresh database               | One migration, zero invoices and zero merchants. Web through Nginx reported healthy DB and Redis. The HTTP test passed without seed. Three paid invoices remained across API and worker restart. |
| Production Compose profile on loopback             | Synthetic runtime values. Both images built. Nginx readiness and the HTTP test passed. The seed command failed as intended.                                                                      |
| Worker still running while API stopped             | Stop API 3 seconds after acceptance for 32 seconds. Invoice paid, one charge, zero late successes.                                                                                               |
| Worker stopped for 33 seconds starting at second 2 | On restart, one charge, attempt failed, invoice unpaid, one Late Success.                                                                                                                        |
| Redis stopped for the same interval                | On reconnect, one charge, attempt failed, invoice unpaid, one Late Success.                                                                                                                      |
| Local seed and cleanup                             | Repeated seed kept two rows. Two cleanups left zero. Reseed restored two. Final cleanup left zero while all three unrelated Chrome invoices remained.                                            |
| Independent queue consumers                        | Two BullMQ consumers registered one scheduler and held different ticks concurrently. A separate locked row was skipped.                                                                          |
| K3s preparation                                    | Bash syntax and invalid-tag rejection checked locally. The subsequent main release is recorded above.                                                                                            |

## Submission regression checks

- [Payment admission](../apps/api/tests/payment/payment-admission.integration.spec.ts) saturates the ordinary pool, holds the invoice lock and supplies HTTP timestamps 1 ms either side of expiry. The original commit leaves one attempt, two Outbox rows and a replay. Rollback leaves no attempt and one expiry. Four occupied admission slots return a retryable 503 for the next request.
- [Recovery](../apps/api/tests/payment/recovery.integration.spec.ts) controls clock expressions in real PostgreSQL transactions. It checks ownership 1 ms before, at and after lease expiry, rollback, timeout recovery with both link states, competing readers, reversed failure order, recovery at 130/190/250 seconds and late reconciliation. OUTBOX_RECOVERED must commit exactly once with its source.
- [Business audit](../apps/api/tests/boundaries.spec.ts) counts rejected and retried requests, including repeated expiry, and checks rollback. [DTO validation](../apps/api/tests/validation.http.integration.spec.ts) covers route variations. Unparseable transport data and unauthenticated access are outside the DTO filter.
- [Web regression tests](../apps/web/src/app/edge-cases.spec.tsx) cover manual resend after disconnect, 408, 503 or timeout, A → B → A account isolation and copying links in all five states.

## Audit regression checks

The original measurement only counted imported files. Both CI and release now include all application TypeScript and TSX, excluding tests, declarations and test helpers. On the same basis, API line coverage rose from 80.17% to 85.48% and web from 71.39% to 83.75%. Reconciliation reached 94.11%, invoice management 75.19%, web API helpers 72.97% and the validation filter 100%. The separate Docker HTTP checks are outside these percentages.

Run `pnpm test:coverage` with the [isolated test services](../README.md#development-and-checks) running. The minimums apply to each project separately. With local Compose up, run `node --test apps/api/tests/http.mjs` to check both the HTTP workflow and Nginx routing.

| Check                        | Local observation                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-22 · concurrent tabs      | Two Chrome tabs submitted different commands for Studio booking. The [second tab](../evidence/payment-links/audit-conflict.png) showed pending with only manual refresh. The database recorded one pending rejection, one attempt and one charge. Both views reached paid.                                                                                                              |
| AC-19 · lost response        | A 28-second PostgreSQL row lock on Design review outlasted the 15-second HTTP timeout. The [resend prompt](../evidence/payment-links/audit-timeout.png) disappeared on [manual refresh](../evidence/payment-links/audit-resolved.png) after the worker settled. One attempt and one charge.                                                                                             |
| AC-28 · malformed URLs       | Chrome showed the [generic error](../evidence/payment-links/audit-invalid.png) for a malformed PNG path. HTTP checks also covered JS and CSS suffixes and a missing static asset.                                                                                                                                                                                                       |
| AC-40–42 · terminal receipts | Injected two synthetic receipts after settlement into the disposable database, without calling recovery directly. The running worker audited one duplicate, flagged one Potential Duplicate Payment and left zero unprocessed receipts. [Scan tests](../apps/api/tests/outbox/payment-scan.service.spec.ts) cover the reverse outcome, concurrent scans, retry and repeated deliveries. |
| AC-43 · cleanup              | [Chrome after reseeding](../evidence/payment-links/audit-recon.png) displayed both read-only rows. In a second cleanup cycle the independent reconciliation above survived. Counts were 1, 1, 3, 1 after clean, clean, seed, clean.                                                                                                                                                     |
| Registration                 | On the isolated stack with Redis stopped, registration returned HTTP 500 and persisted zero accounts for the test address. After restart, the same email returned HTTP 201 and one account.                                                                                                                                                                                             |
| Merchant list                | [A PostgreSQL test](../apps/api/tests/list-refresh.spec.ts) verifies that a pending invoice with no receipt or timeout needs no individual refresh transaction. Expired invoices, stored receipts and timeouts still trigger refresh.                                                                                                                                                   |

The following original Chrome and outage observations predate this follow-up. The follow-up repeated the targeted regressions above. The test provider normally emits a single response per attempt.

## Chrome review of this branch

These earlier captures document PR #3 before merge.

Chrome 159 headless ran through the DevTools Protocol with temporary local profiles, separate payer contexts and no Playwright. The local Compose stack used loopback ports 14200 and 13000. A temporary proxy on 14201 injected faults and compared request bodies and keys without logging credentials or links. The screenshots contain synthetic data only.

| Currency | Method        | First charge succeeded | First charge failed | Successful retry using this method |
| -------- | ------------- | ---------------------: | ------------------: | ---------------------------------: |
| VND      | Card          |                      1 |                   1 |                                  1 |
| VND      | Bank transfer |                      1 |                   1 |                                  1 |
| VND      | QR            |                      1 |                   1 |                                  1 |
| VND      | Wallet        |                      1 |                   1 |                                  1 |
| USD      | Card          |                      1 |                   1 |                                  1 |
| USD      | Bank transfer |                      1 |                   1 |                                  1 |
| USD      | QR            |                      1 |                   1 |                                  1 |
| USD      | Wallet        |                      1 |                   1 |                                  1 |

PostgreSQL joined 16 paid invoices to 24 distinct attempts, 24 mock charges and 24 processed receipts, including 8 failed attempts and zero reconciliation items. Each retry switched method. The [merchant list](../evidence/payment-links/review-merchant.png) showed all 16 paid after manual refresh. A separate run checked failure visibility in two tabs for every currency and method.

| Check            | Observed in Chrome and local services                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01, 02, 27    | Registered a merchant. A frozen tab discarded its unresolved request after logout from another tab. With a temporary 35-second JWT, A expired with a pending create, B created an invoice, then A signed back in and resent the original. A separate run forced identical keys for two accounts using a test-only browser override and timed out both creates. One invoice per merchant remained. Late session events are covered by the React tests.                                                                                                                                                                                                                                                                                                                                       |
| AC-03, 06, 28    | Two isolated anonymous payers and another signed-in merchant opened the same link. No public request carried Authorization. The API exposes six public fields. The HTTP test rejects lower and higher amounts and a changed currency. [Malformed](../evidence/payment-links/review-invalid.png), unknown and tampered links gave the same error. An [expired link](../evidence/payment-links/review-expired.png) retained its invoice.                                                                                                                                                                                                                                                                                                                                                      |
| AC-04, 05, 29–31 | [The form](../evidence/payment-links/review-validation.png) rejected fractional VND and invalid descriptions. Empty, whitespace and 256 characters failed, 255 persisted intact. A zero invoice opened paid with no charge. [USD 1234.5](../evidence/payment-links/review-create.png) arrived as the string `123450`, matched PostgreSQL and displayed as 1,234.50 USD.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| AC-07–13, 35     | [Checkout](../evidence/payment-links/review-checkout.png) → [pending](../evidence/payment-links/review-pending.png) → manual refresh. The first eight tabs made one read and one POST each before refresh. A [failed charge](../evidence/payment-links/review-failed.png) allowed [QR retry](../evidence/payment-links/review-retry-qr.png). Closing a pending tab did not stop settlement. [Customer](../evidence/payment-links/review-customer-paid.png) and [merchant](../evidence/payment-links/review-studio-paid.png) both saw paid. [Mobile](../evidence/payment-links/review-mobile.png) had no horizontal overflow at 412 px. Checked [copy](../evidence/payment-links/review-copy.png) and the clipboard fallback across all states. Cancelled and expired links blocked payment. |
| AC-18, 19, 39    | Offline, 503, timeout and lost response after HTTP 201 were exercised for both create and charge. [Create](../evidence/payment-links/review-merchant-resend.png) blocked a second request across reload. [Checkout](../evidence/payment-links/review-retry.png) kept the original command. The application waited for a click. Chrome itself retried some socket resets with identical bytes. A partial response interrupted after commit reproduced the explicit retry path. Replaying A while B was pending and after B paid never showed an old failure on paid.                                                                                                                                                                                                                         |
| AC-43            | Running the seed twice left [two rows](../evidence/payment-links/review-reconciliation.png) for the sample merchant and zero for a different merchant. Two cleanups left zero sample rows and all 33 unrelated invoices. Seed verifies display and isolation. AC-17 and AC-40–42 use independent provider and recovery integration tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| T27              | Fresh volumes started with zero merchants and invoices. The two HTTP checks passed. Restarting API and worker exposed stale Nginx DNS in Compose. After enabling Docker DNS resolution, the proxied health request passed after restart. CI and Release now share the [same check](../.github/actions/compose-smoke/action.yml).                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Earlier manual Chrome observations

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

| Criteria           | Evidence and limits                                                                                                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01, AC-25–27    | [Account and session tests](../apps/api/tests/auth/auth.service.spec.ts), [guard tests](../apps/api/tests/auth/jwt-auth.guard.spec.ts), [React session cases](../apps/web/src/app/edge-cases.spec.tsx). Concurrent registration, independent sessions, revocation, expiry and account switching.                          |
| AC-02–03, AC-28    | [Ownership and public data](../apps/api/tests/invoice/invoice.service.spec.ts), [HTTP checks](../apps/api/tests/http.mjs), [public Axios checks](../apps/web/src/app/edge-cases.spec.tsx). Compare cross-owner and missing IDs, exact six fields and absence of Bearer on public requests.                                |
| AC-04–06, AC-29–31 | [Money conversions](../apps/web/src/app/money.spec.ts), [validation and persistence](../apps/api/tests/invoice/invoice.service.spec.ts) and direct HTTP attempts to change amount or currency. Both zero currencies reject charge.                                                                                        |
| AC-07–10, AC-13    | [Payment integration matrix](../apps/api/tests/payment/payment.integration.spec.ts) covers all 16 combinations. [Component tests](../apps/web/src/app/app.spec.tsx) cover refresh and reopening. The [local Chrome review](#local-boundary-review) covers all 16 combinations.                                            |
| AC-11–12, AC-35    | [Two lock orders](../apps/api/tests/boundaries.spec.ts), [cancel and retry](../apps/api/tests/invoice/invoice.service.spec.ts) and [exhausted recovery](../apps/api/tests/outbox/payment-scan.service.spec.ts).                                                                                                           |
| AC-14–17, AC-32–34 | [Payment timing](../apps/api/tests/payment/payment.integration.spec.ts), [controlled expiry clock](../apps/api/tests/boundaries.spec.ts) and [claim recovery](../apps/api/tests/outbox/payment-scan.service.spec.ts). Exact deadline, rollback, late responses with B absent, pending or paid, and configuration changes. |
| AC-18–22, AC-36–39 | [Scoped key decisions](../apps/api/tests/schema.spec.ts), [concurrent requests](../apps/api/tests/payment/payment.integration.spec.ts), [manual retry behavior](../apps/web/src/app/edge-cases.spec.tsx). A failed replay does not undo a newer payment.                                                                  |
| AC-23, AC-44       | [Audit counts and rejection causes](../apps/api/tests/boundaries.spec.ts), [receipt order](../apps/api/tests/payment/payment.integration.spec.ts) and [Outbox failure handling](../apps/api/tests/outbox/payment-scan.service.spec.ts).                                                                                   |
| AC-40–43           | [Provider classifications](../apps/api/tests/payment/payment.integration.spec.ts) use real PostgreSQL transactions. [Seed tests](../apps/api/tests/invoice/invoice.service.spec.ts) cover cleanup, repeatability and an existing unmarked account. Seed screenshots demonstrate display only.                             |
| AC-24, AC-45       | [README](../README.md), [agent task logs](../agent-log/), [CI](../.github/workflows/ci.yml) and this review. See the [released smoke check](https://github.com/duydlam/nexxo-payment-links/pull/3#issuecomment-7881279435) for registration and checkout.                                                                 |

## Review boundary

The matrix records the type of evidence for each criterion. Fault injection, simultaneous requests, browser storage events and every payment-method combination were checked with automated tests. The earlier manual browser pass covered representative flows. The later headless review above extends it. Controlled clock, transaction rollback and stale ownership tests run in the backend suite. The earlier checkout captures show the interactive form. The final build replaces the method heading with a status heading when payment actions are unavailable.

For each new release, check the [Waterbase worker prerequisites](RELEASE_SECRETS.md#worker-rollout), review PR checks and match the deployed SHA before repeating the production test. Earlier [local Chrome matrix](https://github.com/duydlam/nexxo-payment-links/pull/1#issuecomment-7864282819) evidence covers eight failed charges followed by eight successful retries.

## API contract used by the three workstreams

The starting revision `b7e2b83` supplied Nest health checks, a demo JWT and an Axios example. Merchant authentication now uses `POST /api/auth/register` and `POST /api/auth/login`. Each returns a merchant, a session ID and a bearer token. The merchant client attaches the token only to management requests. Public endpoints use a separate client.

For example, `POST /api/invoices` with a unique `Idempotency-Key` and `{"description":"Studio","amount":"123450","currency":"USD"}` creates an unpaid 1,234.50 USD invoice. A payment uses `POST /api/public/{token}/charge` with a separate key and `{"method":"card","outcome":"fail"}`. The result contains a reference, the attempt status and a six-field public invoice. The tab reads `GET /api/public/{token}/attempts/{reference}` on demand. A retry of this command after another attempt pays the invoice returns `status=failed` and `invoice.status=paid`. The page shows only the paid invoice. A changed command with the old key returns HTTP 409. If a response is lost, the client waits for an explicit resend with the original key and body.
