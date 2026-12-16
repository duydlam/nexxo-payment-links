<!-- nexxo-fp: 97fe5460 -->

# Production smoke test and CI audit

- Tool and model: Codex / GPT-6
- Task: Re-audit the scaffold, align dotenv examples with app behavior, add a full Compose smoke step to GitHub Actions, run production Compose locally with dummy test credentials, and clean unrelated machine-specific files.
- Files changed: `.codex/config.toml` and `.codex/hooks.json` removed because they embedded machine-specific Seshat paths; `.github/workflows/ci.yml`; `apps/api/package.json`; `apps/api/src/app/app.module.ts`; `apps/web/package.json`; `apps/web/vite.config.mts`; `package.json`; `README.md`; `evidence/SETUP_AUDIT.md`; `agent-log/20261216-092035-production-smoke-and-ci-audit.md`.
- Checks: Nx format check; Nx lint, tests, typecheck, and build for both apps; local Docker Compose build, readiness, API and web smoke; production Compose build, readiness, API and web smoke using local dummy credentials and ports; candidate-code Luhn check; fingerprint audit.
- Outcome: Local and production-mode Compose configurations ran successfully. The production smoke project and temporary volumes were removed. VPS deployment and public GitHub Actions execution remain pending external setup.
