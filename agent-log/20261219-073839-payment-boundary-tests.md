<!-- nexxo-fp: c5a5f9c7 -->

# Payment boundary tests

Tool and model: Codex / gpt-6-luna high

Task: Add focused integration coverage for expiry cutoffs, deterministic cancellation and charge lock orders, and replay and rejection counters.

Files changed

- apps/api/src/boundaries.spec.ts

Checks

- Six integration tests passed against disposable PostgreSQL.
- ESLint and Prettier checks passed.
- The tests use a PostgreSQL clock function in an isolated schema and explicit row and advisory locks. The cancellation-first test skips the preliminary refresh on a fresh invoice to hold the cancellation transaction at the row lock.
