<!-- nexxo-fp: a560a0c8 -->

# PR 6 API audit follow-up

Codex / GPT-6 with three GPT-6 Luna high subagents. Resolve P1 through P3 findings, preserve payment rules, repeat local checks and update the draft without merging.

- Changed API modules and their tests under apps/api, merchant list fetching and tests in apps/web/src/app, README.md, docs/ACCEPTANCE.md and evidence/module-refactor. Subagent logs describe intermediate checks. The final revision prepares an unpublished session before the merchant insert, injects payment settings and uses TypeORM for both worker failure writes.
- Verified Nx uncached lint, typecheck, test and build for both projects. Coverage runs passed 191 API tests and 74 web tests. HTTP and Nginx passed 2/2. Independent PostgreSQL probes verified stale writes were ignored. Malformed charge JSON and DTO rejection each generated an audit record.
- Chrome 159 headless with local CDP verified merchant actions, fail and retry, all 16 combinations and search across 51 invoices. Reviewed ten screenshots. Seed and cleanup twice retained 20 unrelated invoices. Removed both temporary stacks. No production changes.
