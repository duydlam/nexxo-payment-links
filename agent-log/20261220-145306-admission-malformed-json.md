<!-- nexxo-fp: d96805de -->

# Payment admission and malformed JSON

- Tool and model: Codex / GPT-6.
- Task: Audit malformed JSON payloads, require HTTP payment admission wiring, assess rejection-audit SQL, and add HTTP privacy edge coverage.
- Files changed: `apps/api/src/validation.filter.ts`, `apps/api/src/payment/admission/payment-admission.service.ts`, `apps/api/tests/validation.http.integration.spec.ts`.
- Check: Reviewed the diff and verified fingerprints. Integration execution is left to the parent agent's centralized run.
- SQL assessment: Kept the parameterized `INSERT ... SELECT`; it emits one rejection audit row even if the public token has no invoice match.
