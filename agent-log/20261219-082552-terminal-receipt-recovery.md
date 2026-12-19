<!-- nexxo-fp: 403566be -->

# Terminal receipt recovery

- Tool and model — Codex, gpt-6.
- Task — Route unprocessed post-terminal provider receipts through the recurring payment scan and cover retry, duplicate, ordering and concurrency behavior.
- Files changed — apps/api/src/scan.ts, apps/api/src/scan.spec.ts, apps/api/src/payment/payment.service.ts.
- Checks — Targeted PostgreSQL scan suite passed all 11 tests. Prettier and ESLint passed with no findings.
