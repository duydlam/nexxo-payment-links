<!-- nexxo-fp: a4a3f3cd -->

- Tool and model: Codex / GPT-6 Luna high
- Task: Refactor checkout and invoices React features into focused hooks, API functions and presentation components while preserving behavior.
- Files changed: `apps/web/src/app/checkout.tsx`, `apps/web/src/app/checkout-summary.tsx`, `apps/web/src/app/use-checkout-expiry.ts`, `apps/web/src/app/invoices.tsx`, `apps/web/src/app/invoice-api.ts`, `apps/web/src/app/use-invoice-filters.ts`.
- Checks: `pnpm --dir apps/web exec vitest run` (71 passed) and `pnpm --dir apps/web exec tsc --noEmit -p tsconfig.app.json` (passed).
