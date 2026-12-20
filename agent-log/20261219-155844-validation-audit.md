<!-- nexxo-fp: 2144ff91 -->

# Validation and audit coverage

Codex / GPT-6

## Task

Review AC-23 and AC-44 for validation, retries, rejections, expiry, and rollback. Improve the relevant implementation and tests.

## Files changed

- `apps/api/src/validation.filter.ts` recognizes accepted route casing and trailing slashes, validates token format before lookup, and records invoice amount and currency when available.
- `apps/api/src/validation.http.integration.spec.ts` checks repeated HTTP validation failures, route variants, and reuse of the rejected request key without extra work.
- `apps/api/src/boundaries.spec.ts` checks repeated expired requests, audit redaction, transition rollback, and the cancellation expiry race.
- `apps/api/src/merchant/merchant.service.ts` records the expiry reason and cancellation rejection amounts in the expiry race.

## Verification

- The three focused integration suites passed 25 tests against the isolated test database.
- Targeted ESLint and `tsc -b apps/api/tsconfig.json` passed.
- Validation audit covers DTO failures on the invoice and charge routes. It does not claim to audit arbitrary HTTP parsing or authentication failures.
