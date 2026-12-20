<!-- nexxo-fp: 90c83d14 -->

# Public payment link cache

- Tool and model: Codex / GPT-6
- Task: Implement public payment link caching, scoped status lookup and focused unit tests.
- Changed files:
  - apps/api/src/invoice/cache/invoice-cache.keys.ts
  - apps/api/src/invoice/cache/public-payment-link-cache.service.ts
  - apps/api/src/invoice/facades/public-payment-link.facade.ts
  - apps/api/src/invoice/invoice.repository.ts
  - apps/api/tests/invoice/public-payment-link.facade.spec.ts
- Checks: Focused Vitest suite passed seven tests. Strict TypeScript checks passed for the API application and the focused test dependency graph.
