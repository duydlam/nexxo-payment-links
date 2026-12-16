<!-- nexxo-fp: 53ba5c5e -->

# Production release setup audit

- Tool and model: Codex / GPT-6.
- Task: audit and complete the Waterbase production release setup for the Core Technology test scaffold, including a main-branch GitHub Actions workflow, private GHCR images, Kubernetes data/runtime configuration, a restricted SSH deploy path, and readiness evidence.
- Files changed by this task: `.env.example`, `apps/api/.env.example`, `apps/api/src/redis/redis.service.ts`, `apps/web/nginx.conf`, `compose.production.yaml`, `.github/workflows/release.yml`, `docs/RELEASE_SECRETS.md`, `docs/VPS_DEPLOYMENT_CHECKLIST.md`, and this task log. Two additional agent logs record release-workflow and server bootstrap work.
- Waterbase setup: an isolated PostgreSQL database/role, Redis ACL user, runtime Kubernetes Secrets, immutable-image deployment script, and restricted `nexxo-deploy` sudo wrapper were prepared. No application rollout was performed. A dedicated SSH key has not been configured. The existing `ghcr-pull` Secret has not been validated against the new private packages. Cloudflare Tunnel routing remains unchanged.
- Secret handling: real environment files and secret values were not read, printed, committed, or published. Production runtime credentials are held in Kubernetes Secrets pending a Vault write path.
- Verification: `actionlint`, Prettier, Nx format check, lint, tests, typecheck, builds, Docker image builds, Docker Compose syntax, and `git diff --check` passed. Local frontend-to-backend connectivity returned HTTP 200 through both the local API health endpoint and the Nginx `/api/health` proxy. Screenshot proof was captured in the task conversation.
- Remaining production checks: add authorized GitHub SSH secrets after resolving the repository secret handling rule, validate private GHCR pulls, add and verify the public Cloudflare Tunnel route for `nexxo-payment-links.waterbase.io.vn`, run the first GitHub release, and verify deployed pod health before enabling `WATERBASE_PRODUCTION_READY`.
