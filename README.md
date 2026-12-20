<!-- nexxo-fp: 045afdee -->

# Nexxo Payment Links

A merchant creates an immutable invoice, shares a link and sees the outcome of a simulated payment. Anyone with the link can pay without signing up. This [MIT-licensed](LICENSE) technical test uses a mock provider. It never collects card details or moves real money.

[Verification and screenshots](docs/ACCEPTANCE.md) · [Requirements](requirements.md) · [Design](solution.md) · [Implementation plan](implementation-plan.md) · [Release contract](docs/RELEASE_SECRETS.md)

[Try the live app](https://nexxo-payment-links.waterbase.io.vn/register) · [Production verification](https://github.com/duydlam/nexxo-payment-links/pull/3#issuecomment-7881279435)

## Run locally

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

## What protects a payment

- **Money.** React converts ordinary decimal strings into minor units using integer arithmetic. Nest validates a digit string, converts through `BigInt` and writes PostgreSQL `BIGINT`. The API round trips strings. USD has two minor digits, VND has none. Extra zeroes are safe. Fractional minor units, negative numbers, exponential notation and overflow are rejected.
- **Access.** The public URL carries a random 256-bit capability. Forwarding it grants checkout access. Public reads expose six invoice fields. An opaque attempt reference lets the submitting tab check its own result. A separate Axios instance sends no merchant credentials. Management queries include the authenticated merchant ID.
- **Retries.** Each create or charge sends an `Idempotency-Key`. Invoice keys are scoped by merchant. Payment keys are global. PostgreSQL locks the key and invoice, compares a digest of the command and records its decision. A matching retry replays the original result even if another attempt has since paid the invoice. A different command using the same key is refused. A new intentional attempt gets a fresh key. A separate state machine and partial unique index prevent overlapping attempts and multiple successes.
- **Timing.** The link must be valid at backend admission. The API registers a shared invoice lock before parsing a charge body. Expiry waits up to 250 ms for registration and then for admitted transactions. Requests arriving at or after expiry remain ineligible. The timeout starts with attempt creation. A success received strictly before the timeout can pay an invoice after link expiry. Results at or beyond the timeout cannot change the final decision. Receipts are persisted before settlement and ordered by receipt time and PostgreSQL sequence. Duplicate deliveries are audited. Late and potentially duplicate successes have distinct reconciliation entries.
- **Recovery.** PostgreSQL stores two Outbox rows per accepted charge in the same transaction as the attempt. One recurring BullMQ schedule wakes workers. Workers claim rows with `FOR UPDATE SKIP LOCKED`, use expiring claims, and call the shared business service. The mock provider uses the attempt ID for charge deduplication. A stored response survives a process restart. A worker or API read can recover a stalled payment. Exhausted automatic recovery leaves failed work for manual investigation.
- **Audit.** State changes, retries, rejected commands, receipts and reconciliation decisions are traceable in PostgreSQL. The public page and merchant screens do not expose the internal event stream.

### Sign-in and trade-offs

API sessions, business cache and BullMQ use the same Redis logical database. Production defaults to DB 1 and development to DB 0. Set `REDIS_DB` to override both processes together. The Redis account needs `SELECT` for nonzero databases. Retain the application key prefix for ACL isolation and drain or migrate active sessions before changing databases.

The business cache has its own Redis connection. Public reads use one MGET for a complete terminal view, immutable fields or a short-lived negative result, in that order. Mutable status always comes from PostgreSQL. A committed idempotency snapshot can skip the request-key lookup, while PostgreSQL still owns payment admission, state transitions and audit. Cache errors fall back to PostgreSQL. Cleanup requires Redis and purges only the selected fixtures. [Local proof and deployment prerequisites](docs/CACHE_VERIFICATION.md).

Registration prepares a session for a new random merchant ID before attempting the unique account insert. The client receives the bearer only after that insert succeeds. A failed insert triggers session deletion. If Redis is unreachable during cleanup, the unpublished entry expires at the JWT deadline. Registration does not wait on Redis inside its database transaction.

Email and password keep the exercise self-contained. The API hashes passwords with Argon2id and a per-password salt. Signed JWTs carry a merchant and session ID. Redis allows only live sessions until JWT expiry. Logout removes the current session immediately. Other devices keep independent sessions. There is no refresh token.

The requested localStorage bearer token is readable by scripts running in the page. An XSS bug could expose it. A production hardening pass would use an HttpOnly cookie with CSRF protection, enforce a strict content security policy, add throttling and address account enumeration on signup. The local mock deliberately lets the payer select the provider outcome. A real provider would need an authenticated integration and operational reconciliation. No refunds, partial charges, email delivery or live payment rails are included.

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

## Delivery and agent review

[GitHub Actions](.github/workflows/ci.yml) checks branches and PRs. The [main release](.github/workflows/release.yml) publishes immutable private GHCR images and invokes the restricted Waterbase SSH wrapper. See the [production prerequisites](docs/RELEASE_SECRETS.md) before merging. The deployment target is [nexxo-payment-links.waterbase.io.vn](https://nexxo-payment-links.waterbase.io.vn). The [production check for PR #3](https://github.com/duydlam/nexxo-payment-links/pull/3#issuecomment-7881279435) covers release `9fc7547`. Later local changes are evaluated separately in the [acceptance report](docs/ACCEPTANCE.md).

Three parallel GPT-6 Luna agents owned merchant/auth, payment processing and the UI. The lead defined the API contract and schema, implemented the scheduler and integration checks, and checked the results independently. Docker exposed a JWT dependency missing from the merchant module. Browser inspection caught misaligned reconciliation IDs. Both were corrected and rechecked. Further reviews added deterministic boundary tests and late browser-session cases. See [agent logs](agent-log/) and [evaluation results](docs/ACCEPTANCE.md).

The candidate specified the payment boundary and retry rules. A technical resend keeps its key, while a new attempt uses a new one. The candidate also required manual refresh, a read-only reconciliation view and a separate production Redis database. These decisions guided the tests for simultaneous submissions, delayed provider results and independent logouts.

**Log correction.** The original [CI health task](agent-log/20261217-050014-ci-health-smoke.md) records fingerprint `3955ecdd`. Its current path yields `23157f72`. The original log is preserved under the repository's agent instructions.
