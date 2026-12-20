<!-- nexxo-fp: bfbab9be -->

# Config and auth startup hardening

- Tool/model: Codex / GPT-6 Luna high.
- Task: own config, Nest startup and auth transaction versus Redis consistency; inspect related tests and avoid sensitive files.
- Changed: `apps/api/src/app/app.module.ts` validates numeric port and JWT TTL settings at ConfigModule startup; `apps/api/src/auth/auth.service.ts` now commits merchant registration before creating its Redis session.
- Checks: `pnpm nx run api:typecheck --output-style=static` ran and reported errors in concurrently edited payment files plus `tests/validation.http.integration.spec.ts`, with no errors in the changed files. Auth test command was attempted but used unsupported Vitest `--runInBand` and did not execute tests.
- No sensitive files opened; no stage or commit performed.
