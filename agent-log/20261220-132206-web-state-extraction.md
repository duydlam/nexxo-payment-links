<!-- nexxo-fp: 95b09cbf -->

- Tool and model: Codex / GPT-6 Luna high
- Task: Move checkout request/state logic out of render, separate invoice creation dialog, and add regression coverage for request payload/key and stale responses.
- Files changed: `apps/web/src/app/checkout.tsx`, `apps/web/src/app/checkout-api.ts`, `apps/web/src/app/use-checkout.ts`, `apps/web/src/app/invoices.tsx`, `apps/web/src/app/create-invoice-dialog.tsx`, `apps/web/src/app/checkout-time.spec.tsx`.
- Checks: `pnpm --dir apps/web exec vitest run` (73 passed) and `pnpm --dir apps/web exec tsc --noEmit -p tsconfig.app.json` (passed).
