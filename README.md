<!-- nexxo-fp: 045afdee -->

# Nexxo Payment Links

A merchant creates an immutable invoice, shares a link and sees the outcome of a simulated payment. Anyone with the link can pay without signing up. This [MIT-licensed](LICENSE) technical test uses a mock provider. It never collects card details or moves real money.

[Verification and screenshots](docs/ACCEPTANCE.md) · [Requirements](requirements.md) · [Design](solution.md) · [Implementation plan](implementation-plan.md) · [Release contract](docs/RELEASE_SECRETS.md)

[Try the live app](https://nexxo-payment-links.waterbase.io.vn/register) · [Production verification](https://github.com/duydlam/nexxo-payment-links/pull/7#issuecomment-7890942677)

## Scope

Each account represents one merchant. A merchant can register, sign in, create a VND or USD invoice with a description and final amount, copy its link, cancel it while unpaid and review its current status. Links expire after 10 minutes by default. Paid, cancelled and expired links remain readable.

Payers can simulate success or failure with card, bank transfer, QR or wallet. A positive invoice accepts one full payment. A failed attempt can be retried while the link is valid. Merchants can inspect late successes and possible duplicate payments in a read-only reconciliation list.

I chose a mock provider so reviewers can reproduce failures, retries and delayed results without provider credentials. Real charges, partial payments, refunds, automated delivery and multi-user merchant accounts are outside this exercise.

## Run locally with one command

With Docker and Compose v2 installed, run this command from the repository root.

```sh
docker compose up --build
```

Open [the merchant workspace](http://localhost:4200). Nginx proxies `/api` to NestJS. PostgreSQL and Redis use local-only credentials and persistent volumes. The API and the BullMQ worker start independently from one image. Both wait for a serialized, transactional schema migration. A new database starts empty. [Readiness](http://localhost:4200/api/health) checks PostgreSQL and Redis. [Liveness](http://localhost:4200/api/health/live) checks the API process.

1. Choose **Đăng ký**. Enter a display name, email and a test password of 8 to 128 characters.
2. Choose **Tạo hóa đơn**. Enter a description and an amount such as `1234.50` USD. Copy the link with **Sao chép link**. Open it in a private tab.
3. Select a method and choose **Charge Fail**. The page stays pending until you press **Làm mới**. With the defaults, allow about 5 to 10 seconds for the worker. Only the submitting page shows the failure.
4. Switch to another method and choose **Charge Success**. Refresh the checkout and merchant list manually. Both should show `paid`. A new attempt cannot be started on a paid invoice.
5. Try `0.00` USD or `0` VND. The invoice starts paid and keeps a viewable link. Cancel a separate unpaid invoice from its row menu.

![Merchant workspace with USD and VND invoices](evidence/payment-links/merchant.png)

### Optional local reconciliation data

With the local stack running, run `pnpm seed:local` from the repository root. Sign in as `seed@example.test` with the public test password `Nexxo-local-seed-2026!`. Open **Đối soát** to inspect a Late Success and a Potential Duplicate Payment. These are read-only fixtures. The provider classification tests use independent data.

Run `pnpm seed:local:clean` to remove the sample. Both commands can be repeated. The seed records its own IDs and preserves a sample merchant if you created additional invoices under it. An existing unmarked account is never overwritten. Never reuse the test password. The commands require the development Compose profile, local database name and explicit local seed flag. Startup and migrations do not seed data.

## Module ownership

| Module                                                            | Responsibility                                                                                                                                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Merchant](apps/api/src/merchant/) and [Auth](apps/api/src/auth/) | Merchant stores account identity. Auth verifies credentials and owns JWT and Redis session lifecycle.                                                                             |
| [Invoice](apps/api/src/invoice/)                                  | Create, list, read, cancel and scope invoices to the authenticated merchant. Ask Payment to settle outstanding work before returning refreshed state.                             |
| [Payment](apps/api/src/payment/)                                  | Admit a charge, apply idempotency, record provider receipts, settle attempts and classify reconciliation entries. The public service delegates these steps to separate providers. |
| [Reconciliation](apps/api/src/reconciliation/)                    | Persist classifications in the caller's settlement transaction. Expose read-only rows scoped to the current merchant.                                                             |
| [Outbox](apps/api/src/outbox/)                                    | Schedule scans, claim work and manage retries. The worker calls Payment for business transitions.                                                                                 |
| [Merchant UI](apps/web/src/app/invoices.tsx)                      | Coordinate invoice actions. Dedicated hooks manage filters and merchant-scoped lists, and the create dialog owns presentation.                                                    |
| [Checkout UI](apps/web/src/app/checkout.tsx)                      | Render public state. The checkout hook owns requests and retries, and the expiry hook handles clock and tab lifecycle events.                                                     |

TypeORM repositories use the active transaction's manager for locked work. PostgreSQL-specific operations such as advisory locks, lease checks and conditional writes retain explicit SQL. Migrations own the schema. See the [local regression checks](docs/ACCEPTANCE.md#module-refactor).

### Merchant lists

`GET /api/invoices` and `GET /api/reconciliations` return arrays of up to 50 rows, newest first. When `X-Next-Cursor` is present, pass its value as `?after=<uuid>` for the next page. Both the cursor and the result are scoped to the signed-in merchant. The server orders by timestamp and ID together, preserving PostgreSQL timestamp precision. Refresh only settles invoices on that page. The web app reads the pages sequentially so search and counts still cover all records. Browser memory usage therefore grows with the merchant's history.

### Payment jobs

[PaymentJobStrategyFactory](apps/api/src/payment/strategy/payment-job-strategy.factory.ts) selects one Nest provider per outbox job kind. All four mock methods share the same provider behavior.

- [MockProviderResultStrategy](apps/api/src/payment/strategy/mock-provider-result.strategy.ts) prepares an idempotent charge and commits the receipt before settlement.
- [PaymentTimeoutStrategy](apps/api/src/payment/strategy/payment-timeout.strategy.ts) asks settlement to check for a timely receipt without issuing a charge.

[Admission](apps/api/src/payment/admission/) owns intake and idempotency. [Settlement](apps/api/src/payment/settlement/) owns status transitions, receipt ordering and recovery for both strategies. A job with an unknown kind fails before either strategy runs.

## Main decisions and trade-offs

I kept invoice state separate from payment attempts. A failed attempt stays in the audit history while the invoice can still be paid. This adds a second lifecycle but lets a retry return the original outcome without undoing a later success.

I chose a PostgreSQL outbox and one recurring worker scan so closing the browser cannot interrupt settlement. The trade-off is latency. A result can wait for the next scan, and a delayed worker can receive it after the timeout. Manual refresh keeps the UI simple but requires the reviewer to request the latest result.

### Payment rules

- **Money.** React converts ordinary decimal strings into minor units using integer arithmetic. Nest validates a digit string, converts through `BigInt` and writes PostgreSQL `BIGINT`. The API round trips strings. USD has two minor digits, VND has none. Extra zeroes are safe. Fractional minor units, negative numbers, exponential notation and overflow are rejected.
- **Access.** The public URL carries a random 256-bit capability. Forwarding it grants checkout access. Public reads expose six invoice fields. An opaque attempt reference lets the submitting tab check its own result. A separate Axios instance sends no merchant credentials. Management queries include the authenticated merchant ID.
- **Retries.** Each create or charge sends an `Idempotency-Key`. Invoice keys are scoped by merchant. Payment keys are global. On a cache miss, PostgreSQL serializes requests for the same key, compares the command digest and records the decision. Payment admission and invoice locking still apply on a cache hit. A matching retry replays the original result even if another attempt has since paid the invoice. A different command using the same key is refused. A new intentional attempt gets a fresh key. A separate state machine and partial unique index prevent overlapping attempts and multiple successes.
- **Timing.** The link must be valid at backend admission. The API registers a shared invoice lock before parsing a charge body. Expiry waits up to 250 ms for registration and then for admitted transactions. Requests arriving at or after expiry remain ineligible. The timeout starts with attempt creation. A success received strictly before the timeout can pay an invoice after link expiry. Results at or beyond the timeout cannot change the final decision. Receipts are persisted before settlement and ordered by receipt time and PostgreSQL sequence. Duplicate deliveries are audited. Late and potentially duplicate successes have distinct reconciliation entries.
- **Recovery.** PostgreSQL stores two Outbox rows per accepted charge in the same transaction as the attempt. One recurring BullMQ schedule wakes workers. Workers claim rows with `FOR UPDATE SKIP LOCKED`, use expiring claims, and call the shared business service. The mock provider uses the attempt ID for charge deduplication. A stored response survives a process restart. A worker or API read can recover a stalled payment. Exhausted automatic recovery leaves failed work for manual investigation.
- **Audit.** State changes, retries, rejected commands, receipts and reconciliation decisions are traceable in PostgreSQL. The public page and merchant screens do not expose the internal event stream.

### Redis and merchant sessions

API sessions, business cache and BullMQ use the same Redis logical database. Production defaults to DB 1 and development to DB 0. Set `REDIS_DB` to override both processes together. The Redis account needs `SELECT` for nonzero databases. Retain the application key prefix for ACL isolation and drain or migrate active sessions before changing databases.

The business cache has its own Redis connection. Public reads use one MGET for a complete terminal view, immutable fields or a short-lived negative result, in that order. Mutable status always comes from PostgreSQL. A committed idempotency snapshot can skip the request-key lookup, while PostgreSQL still owns payment admission, state transitions and audit. Cache errors fall back to PostgreSQL. Cleanup requires Redis and purges only the selected fixtures. [Local proof and deployment prerequisites](docs/CACHE_VERIFICATION.md).

Registration prepares a session for a new random merchant ID before attempting the unique account insert. The client receives the bearer only after that insert succeeds. A failed insert triggers session deletion. If Redis is unreachable during cleanup, the unpublished entry expires at the JWT deadline. Registration does not wait on Redis inside its database transaction.

Email and password keep the exercise self-contained. The API hashes passwords with Argon2id and a per-password salt. Signed JWTs carry a merchant and session ID. Redis allows only live sessions until JWT expiry. Logout removes the current session immediately. Other devices keep independent sessions. There is no refresh token.

### Proposed authentication and abuse prevention improvements

The demo stores a one-hour bearer token in `localStorage` by default. This keeps the browser client simple, but a script injected into the page can read the token. The following changes are proposed for a production rollout.

| Proposed change                                                                                                                                                                                       | Benefit and trade-off                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move the merchant session to a [Secure, HttpOnly cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) with an explicit `SameSite` policy.                          | JavaScript cannot read the cookie. Browsers send it automatically on matching requests, so protect state-changing routes against CSRF. Keep public checkout independent of merchant credentials and use a strict content security policy to reduce XSS risk.                                                                             |
| Add a CAPTCHA or [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) to login and registration. Validate the challenge on the server.             | This helps reduce automated registrations and login abuse. Challenges can block legitimate users, so provide an accessible retry path and handle verification outages. Also review signup errors that reveal registered addresses.                                                                                                       |
| After password verification, require a short-lived, single-use OTP sent by email or SMS to a previously verified address or phone number before issuing the session. Limit attempts and resends.      | A second step helps when a password leaks, but delivery adds delay, cost and recovery work. Email may share the same compromised credentials and SMS is vulnerable to SIM swaps. Prefer passkeys for stronger [multi-factor authentication](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html). |
| Review [Cloudflare DDoS protection](https://developers.cloudflare.com/ddos-protection/) and configure [rate limits](https://developers.cloudflare.com/waf/rate-limiting-rules/) per route and method. | Apply tighter limits to login, registration, OTP and charge requests than to public reads. Combine edge limits by IP with application limits by account. Monitor false positives on shared networks and keep legitimate payment retries possible with the original key.                                                                  |

### Checkout timing

Four dedicated database connections per API replica bound concurrent admissions. A full pool or registration exceeding 250 ms returns HTTP 503. A reserved request with an unfinished body times out after five seconds with HTTP 408. The payer can manually resend the original command with its original key. Keep API and database clocks synchronized.

The checkout uses the API response header `X-Server-Time` and elapsed browser time. An idle unpaid link loses its charge buttons at the estimated deadline. The API makes the final decision. After a suspected clock pause, an unpaid checkout checks the server once before allowing a new charge. If offline, use **Làm mới trạng thái** after reconnecting. Pending payments continue through expiry and the payer refreshes manually. See the [Chrome experiment](docs/ACCEPTANCE.md#checkout-after-a-suspended-tab).

## Configuration

Nest loads dotenv configuration through ConfigModule. Vite loads the web settings at build time. Compose supplies defaults and accepts overrides from the shell or a local `.env`. Use the tracked example files as templates. Keep private configuration out of Git. Restart with `docker compose up -d --build` after edits.

| Setting                                        |   Default | Effect                                      |
| ---------------------------------------------- | --------: | ------------------------------------------- |
| PAYMENT_LINK_TTL_MS                            |    600000 | Lifetime of new invoices                    |
| MOCK_PROVIDER_DELAY_MS                         |      5000 | Earliest delivery for new attempts          |
| PAYMENT_TIMEOUT_MS                             |     30000 | Exclusive success deadline for new attempts |
| PAYMENT_SCAN_INTERVAL_MS                       |      5000 | Recurring worker interval                   |
| OUTBOX_LEASE_MS                                |     15000 | Claim lifetime                              |
| OUTBOX_MAX_RETRIES                             |         3 | Technical retries including crash takeovers |
| OUTBOX_BACKOFF_MS / OUTBOX_BACKOFF_FACTOR      |  5000 / 2 | Initial backoff and multiplier              |
| OUTBOX_MAX_RECOVERIES / OUTBOX_RECOVERY_MS     | 3 / 60000 | Recovery budget and delay                   |
| PUBLIC_PAYMENT_LINK_CACHE_TTL_SECONDS          |    604800 | Immutable and terminal view TTL             |
| PUBLIC_PAYMENT_LINK_NEGATIVE_CACHE_TTL_SECONDS |        30 | Missing public link TTL                     |
| IDEMPOTENCY_CACHE_TTL_SECONDS                  |     86400 | Committed request decision TTL              |
| REDIS_CACHE_TIMEOUT_MS                         |        50 | Business cache read/write deadline          |
| JWT_TTL_SECONDS                                |      3600 | Session lifetime                            |

To exercise late success, set `MOCK_PROVIDER_DELAY_MS=40000` with the default timeout and restart. Create a new payment and choose success. Refresh after 30 seconds and check reconciliation after the delayed delivery. Restore the defaults afterwards. Existing invoices and attempts retain their original times.

## Development and checks

Use Node 22 and the pinned pnpm version from `package.json`. Nx orchestrates React/MUI, NestJS, TypeORM, Vitest, ESLint and builds. Husky runs lint-staged and commitlint.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
docker compose -f compose.test.yaml up -d --wait
pnpm test:coverage
docker compose -f compose.test.yaml down -v
```

The CI and release workflows run `pnpm test:coverage` against the full application source in each project, including files never imported by tests. The minimums are 80% lines, 77% statements, 73% branches and 75% functions. View the HTML reports under `apps/{api,web}/test-output/vitest/coverage/`. Run `pnpm test:integration` for the backend suite alone.

[API tests](apps/api/tests/) mirror the module layout in `apps/api/src`. Vitest discovers the specs there. The HTTP smoke test runs separately with Node, and the crash fixture runs as a child process.

The regular test target skips suites requiring external services. The separate integration command requires a disposable PostgreSQL instance on loopback port 15489 and Redis on 16389. Each backend suite creates and drops its own database. With the full local application running, `node --test apps/api/tests/http.mjs` checks the HTTP contract and actual worker using synthetic accounts. It creates persistent local test invoices. Chrome inspection is manual. CI runs the quality checks, integration suite and Compose HTTP check.

## How I evaluated the agents’ code

I checked each workstream against observable outcomes. For payments, I compared HTTP responses with the rows written by the API and worker. A successful response alone would miss a duplicate charge.

| Risk                                 | Evaluation and pass condition                                                                                                                                                                                                                                                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duplicate or conflicting payments    | [Payment integration tests](apps/api/tests/payment/payment.integration.spec.ts) check that retries return the original attempt and conflicting requests create no additional work. [Admission tests](apps/api/tests/payment/payment-admission.integration.spec.ts) exercise expiry races, disconnects and capacity limits. |
| Lost work after a crash              | [Worker crash tests](apps/api/tests/payment/worker-crash.integration.spec.ts) interrupt processing after a charge or receipt. Recovery must settle the original attempt without an extra charge.                                                                                                                           |
| Cross-merchant access or leaked data | [Invoice tests](apps/api/tests/invoice/invoice.service.spec.ts) check ownership and the six public fields. The [HTTP smoke test](apps/api/tests/http.mjs) exercises access control and background processing through the running stack.                                                                                    |
| Broken retries in the UI             | [Browser component tests](apps/web/src/app/edge-cases.spec.tsx) simulate disconnects, timeouts and reloads. Reconnection alone must never submit a payment. An explicit resend must preserve the original key and payload.                                                                                                 |
| Stale or unavailable cache           | [Cache tests](apps/api/tests/cache/) cover timeouts, invalid snapshots and cleanup. The [public link tests](apps/api/tests/invoice/public-payment-link.facade.spec.ts) verify that mutable state is refreshed and terminal views can be served directly.                                                                   |

In the [recorded cache verification run](docs/CACHE_VERIFICATION.md), 238 API tests and 74 web tests passed, including 47 cache tests in the API total. Two HTTP checks passed separately. Chrome covered all 16 combinations of two currencies, four methods and two outcomes. PostgreSQL confirmed eight successful payments and eight failed attempts with unpaid invoices. See the [acceptance report](docs/ACCEPTANCE.md) for boundary cases and screenshots.

## Delivery and where I stepped in

[GitHub Actions](.github/workflows/ci.yml) checks branches and PRs. The [release workflow](.github/workflows/release.yml) skips pushes to `main` that only change Markdown, MDX, `docs/`, `agent-log/` or `evidence/`. Other pushes to `main` publish private GHCR images tagged with the commit SHA and invoke the restricted Waterbase SSH wrapper. See the [release contract](docs/RELEASE_SECRETS.md) and [production verification for PR #7](https://github.com/duydlam/nexxo-payment-links/pull/7#issuecomment-7890942677).

Three parallel GPT-6 Luna agents owned merchant/auth, payment processing and the UI. The lead agent coordinated the API contract and schema, implemented the scheduler and ran integration checks across the three workstreams. Docker exposed a JWT dependency missing from the merchant module. Browser inspection caught misaligned reconciliation IDs. Both were corrected and rechecked. Further reviews added deterministic boundary tests and late browser-session cases. See [agent logs](agent-log/) and [evaluation results](docs/ACCEPTANCE.md).

I specified the payment boundary and retry rules. A technical resend keeps its key, while a new attempt uses a new one. I also required manual refresh, a read-only reconciliation view and a separate production Redis database. These decisions guided the tests for simultaneous submissions, delayed provider results and independent logouts.

**Log correction.** The original [CI health task](agent-log/20261217-050014-ci-health-smoke.md) records fingerprint `3955ecdd`. Its current path yields `23157f72`. The original log is preserved under the repository's agent instructions.
