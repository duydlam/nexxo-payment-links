<!-- nexxo-fp: 303ca0dd -->

# Payment settlement extraction

- Tool and model: Codex / GPT-6 Luna high
- Task: Extract payment settlement and receipt/recovery handling into a dedicated service while preserving PaymentService public methods and constructor compatibility, then add focused regression coverage.
- Files changed: `apps/api/src/payment/payment-settlement.service.ts`, `apps/api/src/payment/payment-settlement.service.spec.ts`, `apps/api/src/payment/payment.service.ts`.
- Check: `pnpm exec vitest run apps/api/src/payment/payment-settlement.service.spec.ts` passed (1 test). API typecheck still reports unrelated concurrent merchant errors and a declaration build ordering issue; payment-specific output was limited to fixed unused-import/test-cast issues.
