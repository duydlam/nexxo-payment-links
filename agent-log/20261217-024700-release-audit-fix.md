<!-- nexxo-fp: e7e8ca1f -->

# Release audit and health-check fix

- Tool and model: Codex / GPT-6.
- Task: Audit the production release configuration, repair the Docker Compose web health-check failure, verify private GHCR access and restricted SSH readiness, and prepare the main-branch release deployment.
- Repository changes: `.github/workflows/release.yml`, `apps/web/Dockerfile`, `apps/web/nginx.conf` (removed), `apps/web/nginx.conf.template`, `compose.yaml`, `compose.production.yaml`, `docs/RELEASE_SECRETS.md`, and `docs/VPS_DEPLOYMENT_CHECKLIST.md`.
- Server configuration change: `/opt/waterbase/deploy/nexxo-payment-links/deploy.sh` now injects the in-cluster API service DNS into the web pod so the shared Nginx template can start in local Compose and Kubernetes.
- GitHub setup: both GHCR packages are private; the five documented Waterbase SSH secret names are present, including the dedicated deploy private key and pinned host key. Repository variables `GHCR_PRIVATE_READY=true` and `WATERBASE_DEPLOY_READY=true` are present. No secret values were read back or recorded.
- Verification: Nx format, lint, test (3 tests), typecheck, and build passed. `actionlint` passed for CI and release workflows. Local Compose `up --wait` passed for API, web, Postgres, and Redis, and both the web root and proxied `/api/health` smoke tests passed. Production Compose config and `git diff --check` passed. The server script passed `bash -n`. Strict SSH authentication worked, and the restricted wrapper rejected invalid image references without applying Kubernetes resources.
- Private-image test: a temporary Pod using `prod/ghcr-pull` successfully pulled and started both private images. A transient GHCR DNS lookup failure cleared on retry. The temporary Pod was removed, and there are no app Deployments or Services in `prod` yet.
- Initial CI run #7 failed because the Nginx config used the cluster-only API service DNS in a local Compose container. The config is now rendered at container startup from `API_SERVICE_HOST`, supplied by Compose and by the Kubernetes deployment script.
- Remaining operation: commit and push the repair. The main-branch release workflow will then publish the private images and run the prepared deployment. Add and verify the approved Cloudflare Tunnel route only after the new pods and probes are healthy.
