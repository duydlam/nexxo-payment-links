<!-- nexxo-fp: 48f48d90 -->

# Business cache verification

Local run on 2026-12-20 against a disposable Compose project with PostgreSQL, Redis DB 1, API, worker and Nginx. The runtime containers mounted fresh Nx builds read-only. The GitHub Actions Compose smoke job builds the images separately.

## Release prerequisite

Waterbase Redis ACL dry runs allowed GET, SET with EX and NX, DEL, EXISTS and SELECT 1 for the application. **MGET was denied.** Before rollout, grant MGET persistently to the application identity within its existing key scope and repeat the three-key ACL dry run. The audit made no changes to production. Until then public reads fall back to PostgreSQL.

## Automated checks

| Check                                    | Result                               |
| ---------------------------------------- | ------------------------------------ |
| Nx format, lint, typecheck, test, build  | Passed for the workspace             |
| Six focused cache test files             | 47/47 passed, included in API totals |
| API including existing integration suite | 238/238 passed across 32 files       |
| Web                                      | 74/74 passed across 5 files          |
| HTTP through API and Nginx               | 2/2 passed                           |

Run `pnpm nx format:check --all`, `pnpm nx run-many -t lint typecheck test build --skip-nx-cache`, then `pnpm test:coverage` with the disposable services in `compose.test.yaml`. The HTTP contract in `apps/api/tests/http.mjs` uses HTTP_TEST_PORT and HTTP_WEB_PORT.

| V8 coverage | Statements | Branches | Functions |  Lines |
| ----------- | ---------: | -------: | --------: | -----: |
| API         |     90.44% |   82.34% |    91.60% | 92.76% |
| Web         |     85.64% |   81.23% |    82.31% | 88.74% |

Focused tests cover connection loss, bounded reads and writes, safe logs, fixed expiry, malformed snapshots, replay and mismatch, ownership, audit failure, rollback, timeout, lost targets and scoped cleanup. These are unit tests. The following observations come from local smoke checks.

## Redis and PostgreSQL observations

- Two GETs for the same valid, unknown token returned 404. One negative key appeared with 30 seconds remaining and decreased to 15 seconds.
- Before seeding, DB 1 held 18 immutable entries, 1 terminal view, 20 invoice decisions and 23 payment decisions. Remaining TTLs were 604766–604775, 604799, 86366–86375 and 86366–86385 seconds respectively. DB 0 had no business cache entries.
- On the disposable Redis instance only, disabling MGET for one warm public read produced a structured fallback with reason `command_failed`. Before, during and after denial, HTTP returned 200, paid and exactly six fields. Restoring permission produced a hit. Across the run, API logs recorded 29 MGETs, 48 GETs, 10 hits, 66 misses and one induced fallback.
- The fixture cleanup ran twice. Both seeded links returned HTTP 200 with six fields. The existing terminal entry survived both cleanups. Unit tests also simulate Redis failing before removal and a late write after commit.

| Stage                            | Invoices | Reconciliations | Terminal entries |
| -------------------------------- | -------: | --------------: | ---------------: |
| Baseline                         |       20 |               0 |                1 |
| Seed twice, then read both links |       22 |               2 |                3 |
| Clean once                       |       20 |               0 |                1 |
| Clean again                      |       20 |               0 |                1 |

## Chrome 159 local evidence

Headless Chrome with a temporary profile and DevTools Protocol. Each matrix case sent one charge and two public reads, with manual refresh and no merchant bearer. PostgreSQL confirmed 16 attempts, 16 distinct combinations, eight succeeded with paid invoices and eight failed with unpaid invoices.

| Currency | Card        | Bank        | QR          | Wallet      |
| -------- | ----------- | ----------- | ----------- | ----------- |
| VND      | Both passed | Both passed | Both passed | Both passed |
| USD      | Both passed | Both passed | Both passed | Both passed |

The separate merchant journey covered registration, creation, copy, card failure, retry by QR, paid, logout and login, followed by two paid link reloads.

- [01-create](../evidence/business-cache/01-create.png)
- [02-invoice](../evidence/business-cache/02-invoice.png)
- [03-checkout](../evidence/business-cache/03-checkout.png)
- [04-pending](../evidence/business-cache/04-pending.png)
- [05-retry-qr](../evidence/business-cache/05-retry-qr.png)
- [06-paid](../evidence/business-cache/06-paid.png)
- [07-merchant-paid](../evidence/business-cache/07-merchant-paid.png)
- [08-mobile-wallet](../evidence/business-cache/08-mobile-wallet.png)
- [09-mobile-paid](../evidence/business-cache/09-mobile-paid.png)
