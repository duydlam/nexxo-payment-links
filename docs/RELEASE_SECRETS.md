<!-- nexxo-fp: 8bbcf69c -->

# Release workflow configuration contract

The `Release` workflow runs on pushes to `main`. It runs format, lint, tests, typecheck, and builds. GHCR publishing is enabled after both packages are private and K3s can pull both images using the read-only `ghcr-pull` secret. SSH deployment also requires `WATERBASE_DEPLOY_READY=true` after the restricted SSH account, pinned host key, deploy wrapper, and runtime configuration are verified.

## GitHub Actions secrets

Configure these repository secrets before enabling a production release.

| Secret                      | Purpose                                                                                             | Source                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `WATERBASE_SSH_HOST`        | SSH hostname or IP for the authorized Waterbase deploy host                                         | Waterbase operator                                            |
| `WATERBASE_SSH_USER`        | Restricted SSH account that can run the deploy script                                               | Waterbase operator                                            |
| `WATERBASE_SSH_PORT`        | SSH port                                                                                            | Waterbase operator                                            |
| `WATERBASE_SSH_PRIVATE_KEY` | Dedicated deployment key, stored only as a GitHub Actions secret and on the authorized SSH endpoint | Generate specifically for this workflow                       |
| `WATERBASE_SSH_KNOWN_HOSTS` | Pinned SSH host-key entry for strict host verification                                              | Verify against the server console or trusted operator channel |

Set `GHCR_PRIVATE_READY=true` only after both GHCR package settings show private visibility and K3s has authenticated pulls for both images. Until then, main-branch quality checks run and publishing is skipped. Set `WATERBASE_DEPLOY_READY=true` after the SSH host key and restricted account, private-image pull Secret, server deployment script, and runtime secrets are verified. Until both variables are true, deployment is skipped. The Cloudflare Tunnel route is added after the first deployment reports healthy pods and probes, so the public hostname never points at an unready application.

The workflow uses the automatically provided `GITHUB_TOKEN` with `packages: write` to publish images. No PostgreSQL, Redis, or JWT credentials are passed through GitHub Actions. Keep application runtime configuration in the server-side secret store and expose it to Kubernetes without printing its values. The API runtime Secret must include `JWT_SECRET`, and production must set `AUTH_DEMO_ENABLED=false` before an image containing `AuthModule` is deployed.

## Image contract

- API image: `ghcr.io/duydlam/nexxo-payment-links-api:sha-<commit-sha>`
- Web image: `ghcr.io/duydlam/nexxo-payment-links-web:sha-<commit-sha>`
- The deploy invocation passes the API image first and the web image second.
- The web image is built with `VITE_API_BASE_URL=/api` for same-host routing.
- The GHCR packages must remain private. Confirm visibility in GitHub package settings before setting `GHCR_PRIVATE_READY=true`. A dedicated read-only GHCR token must be provisioned out of band as a Kubernetes image-pull Secret for both app workloads. Keep that token on the server/K3s side. Do not pass it through GitHub Actions.

## Server invocation

Infra audit confirmed this server-side interface:

```sh
bash /opt/waterbase/deploy/nexxo-payment-links/deploy.sh \
  ghcr.io/duydlam/nexxo-payment-links-api:sha-<commit-sha> \
  ghcr.io/duydlam/nexxo-payment-links-web:sha-<commit-sha>
```

The restricted SSH user invokes the root-owned sudo wrapper, which calls the server deployment script. The wrapper consumes the API ref first and the web ref second. Do not put connection strings, passwords, private keys, or generated credentials in this document or the repository.

## Released configuration

- Five Waterbase SSH secrets are configured, with the dedicated key and host fingerprint kept out of logs and repository files.
- Both GHCR packages are private. The K3s `ghcr-pull` secret successfully pulled both packages.
- Cloudflare Tunnel routes `nexxo-payment-links.waterbase.io.vn` to the web Service. The [production check](https://github.com/duydlam/nexxo-payment-links/pull/2#issuecomment-7869964753) verified checkout, API sessions and the BullMQ scheduler on Redis DB 1. Keep the API and worker on the same Redis database.
- Keep a unique strong `JWT_SECRET` in the API runtime Kubernetes Secret. Do not use the local template value in production.

## Worker rollout

The existing two-image SSH contract stays in place. The branch includes the migration and worker hook. A branch push does not install server-owned scripts or change Redis permissions.

1. Review and install [prepare-worker.sh](../deploy/prepare-worker.sh) and [worker.yaml](../deploy/worker.yaml) alongside the server-owned `deploy.sh` under `/opt/waterbase/deploy/nexxo-payment-links`. Keep all three owned by root and non-writable by the SSH account.
2. Verify `prod` has the referenced runtime, Redis and image-pull Secrets. The API and worker must share database, Redis key prefix and clock settings. Check the scoped Redis ACL with a disposable scheduler, including BullMQ script execution, queue data structures, blocking operations and Redis client metadata. The old ping-only check cannot certify these operations. Keep the application's key namespace isolated.
3. After validating both immutable image arguments and before updating API or web, call `bash /opt/waterbase/deploy/nexxo-payment-links/prepare-worker.sh "$1"` from the server deployment script. Stop on a non-zero exit. The hook waits for migration completion, then rolls the independent worker Deployment using the API image.
4. Confirm the worker can advance the recurring schedule, HTTP readiness passes and a test checkout reaches a final state. If any check fails, stop the rollout. Keep the previous image pair for rollback and check schema compatibility first. Never drop the payment tables as part of image rollback.

For a standalone production-like Docker environment, supply private values based on `.env.production.example` and run `docker compose --env-file .env.production -f compose.production.yaml up --build -d --wait`. Use `VITE_API_BASE_URL=/api` behind the same-origin proxy. The local development seed is disabled.
