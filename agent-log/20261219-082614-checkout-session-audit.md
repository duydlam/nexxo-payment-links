<!-- nexxo-fp: 9c12838c -->

# Checkout and session audit

- Tool and model: Codex / gpt-6-luna high
- Task: Fix checkout recovery for HTTP 409 and terminal refresh results, add focused UI coverage for payment conflicts, invoice actions, reconciliation display, API authorization and session handling.
- Files changed: `apps/web/src/app/checkout.tsx`, `apps/web/src/app/audit-cases.spec.tsx`.
- Checks: `pnpm exec vitest run --config apps/web/vite.config.mts` passed all 43 frontend tests. `pnpm exec tsc -b apps/web` and ESLint passed.
- Session marker note: Revocation markers remain durable so a suspended tab cannot revive a logged-out session's pending request. Safe bounded cleanup needs shared server state or a browser mechanism that can confirm every tab has consumed the revocation.
