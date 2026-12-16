<!-- nexxo-fp: 8bbcf69c -->

# Release workflow configuration contract

The `Release` workflow runs on pushes to `main`. It runs format, lint, tests, typecheck, and builds. GHCR publishing is disabled until the repository variable `GHCR_PRIVATE_READY` is set to `true`. SSH deployment also requires `WATERBASE_PRODUCTION_READY=true`.

## GitHub Actions secrets

Configure these repository secrets before enabling a production release.

| Secret                      | Purpose                                                                                             | Source                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `WATERBASE_SSH_HOST`        | SSH hostname or IP for the authorized Waterbase deploy host                                         | Waterbase operator                                            |
| `WATERBASE_SSH_USER`        | Restricted SSH account that can run the deploy script                                               | Waterbase operator                                            |
| `WATERBASE_SSH_PORT`        | SSH port                                                                                            | Waterbase operator                                            |
| `WATERBASE_SSH_PRIVATE_KEY` | Dedicated deployment key, stored only as a GitHub Actions secret and on the authorized SSH endpoint | Generate specifically for this workflow                       |
| `WATERBASE_SSH_KNOWN_HOSTS` | Pinned SSH host-key entry for strict host verification                                              | Verify against the server console or trusted operator channel |

Set `GHCR_PRIVATE_READY=true` only after both GHCR package settings show private visibility. Until then, main-branch quality checks run and publishing is skipped. Set `WATERBASE_PRODUCTION_READY=true` only after the SSH host key and restricted account, private-image pull Secret, server deployment script, and Cloudflare Tunnel hostname route are verified. Until both variables are true, deployment is skipped. Do not set either variable during initial setup.

The workflow uses the automatically provided `GITHUB_TOKEN` with `packages: write` to publish images. No PostgreSQL or Redis credentials are passed through GitHub Actions. Keep application runtime configuration in the server-side secret store and expose it to Kubernetes without printing its values.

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

## Pending inputs

- Set the five Waterbase SSH secrets after the host account and pinned host key are verified.
- Confirm both package visibilities are private, then set `GHCR_PRIVATE_READY=true`.
- Verify the read-only GHCR image-pull Secret named `ghcr-pull` directly on the server/K3s side and attach it to both workloads before deploying private images.
- Configure and verify the Cloudflare Tunnel route and TLS for `nexxo-payment-links.waterbase.io.vn` before enabling deployment.
