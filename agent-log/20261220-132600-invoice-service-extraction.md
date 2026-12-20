<!-- nexxo-fp: 40aa4f19 -->

# Invoice service extraction

- Tool and model: Codex / GPT-6 Luna
- Task: Refactor invoice service code under invoice ownership, move its behavioral spec, extract amount normalization, and centralize invoice constants.
- Files changed: invoice service, repository spec, constants, DTO, creation utility, and moved service spec under apps/api/src/invoice/.
- Checks: Targeted Vitest repository and amount normalization tests.
