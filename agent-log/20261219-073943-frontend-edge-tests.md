<!-- nexxo-fp: 442f69c0 -->

# Frontend edge-case tests

- Tool and model: Codex / gpt-6-luna high
- Task: Add focused component tests for uncertain requests, session isolation and public links.
- Files changed: `apps/web/src/app/edge-cases.spec.tsx`.
- Checks: TypeScript build, ESLint and all 34 frontend tests passed. Twelve new tests cover HTTP 503 and timeout manual retries, same-key merchant isolation with late session events, terminal and invalid links, and authorization headers on public requests.
