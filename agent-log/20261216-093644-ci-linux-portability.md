<!-- nexxo-fp: 418e7e64 -->

# CI Linux portability fix

- Tool and model: Codex / GPT-6.
- Task: diagnose and fix the failed GitHub Actions quality job while keeping the scaffold free of Payment Links business behavior.
- Files changed: `apps/api/package.json`, `.github/workflows/ci.yml`, `apps/api/webpack.config.js`, `apps/web/package.json`, and `.gitignore`.
- Findings: Linux reproduction showed the Nest webpack config referenced an untracked, empty `src/assets` directory. React typecheck and the web build also shared the `dist` output directory concurrently. The Nx build targets now wait for typecheck, the missing asset reference was removed, and CI emits static verbose output. Local `.codex/` configuration is ignored to keep workstation-specific paths out of the public repository.
- Verification: format check passed. Nx lint, tests, typecheck, and builds passed on local macOS and a clean Linux Node 22 / pnpm 11 checkout. Docker Compose built and started successfully, API and web health probes passed, and the browser confirmed the FE Axios request reached `GET /api/health` without console errors. GitHub Actions run [49765052315](https://github.com/duydlam/nexxo-payment-links/actions/runs/49765052315) passed all quality and Compose smoke-test steps on commit `c471249e6e9cbf8f0132eab27bdd76ce71c87980`.
