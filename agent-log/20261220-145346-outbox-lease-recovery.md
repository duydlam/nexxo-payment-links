<!-- nexxo-fp: bf11033f -->

# Outbox lease and recovery fixes

- Tool/model: Codex / GPT-6.
- Task: Fix lease ownership after lock waits, recovery takeover checks, outbox scan ordering and typing; centralize worker ownership checks for settlement.
- Files changed: `apps/api/src/outbox/outbox.repository.ts`, `apps/api/src/payment/settlement/settlement.repository.ts`, `apps/api/src/payment/payment.types.ts`, `apps/api/tests/payment/recovery.integration.spec.ts`.
- Checked: ran `pnpm exec nx run api:typecheck --output-style=static`. It fails on existing concurrent changes in invoice and payment admission/validation, and initially reported a settlement export issue; added the compatibility re-export. Added a PostgreSQL row-lock/lease-expiry concurrency regression in `recovery.integration.spec.ts`; targeted Vitest command completed with integration suite skipped (20 skipped because integration prerequisites are unavailable).
