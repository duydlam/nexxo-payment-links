<!-- nexxo-fp: 70672278 -->

# Registration session failure handling

Tool and model: Codex / GPT-6

Task: Fix partial merchant registration when Redis session creation fails. Add service failure tests and an HTTP integration test for validation rejection auditing.

Files changed

- apps/api/src/auth/auth.service.ts
- apps/api/src/auth/auth.service.spec.ts
- apps/api/src/validation.http.integration.spec.ts

Checks

- TypeScript application compilation passed.
- ESLint and Prettier passed.
- 17 targeted tests passed across authentication, guard and HTTP validation suites.
- Registration failure tests confirm neither a Redis session failure nor JWT signing failure leaves an account row behind.
- The HTTP test confirms a malformed invoice request returns 400 and records one redacted validation rejection event.
