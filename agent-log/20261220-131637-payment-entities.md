<!-- nexxo-fp: 3d6578af -->

# Payment entity registration

- Tool and model: Codex / GPT-6 Luna high
- Task: Add payment-owned TypeORM entities, register them in PaymentModule, and use repositories for straightforward payment attempt and outbox inserts/lookup while preserving transactional query ordering.
- Files changed: `apps/api/src/payment/entities/index.ts`, `apps/api/src/payment/payment.module.ts`, `apps/api/src/payment/payment.service.ts`.
- Check: `pnpm exec nx run api:typecheck` passed.
