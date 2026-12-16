<!-- nexxo-fp: 31ee398b -->

# VPS release and deployment checklist

## Audit before setup

- [x] Read the hiring brief, inspect the current branch/worktree, and check the repository state.
- [x] Review the existing deployment conventions from history without treating them as proof of current server state.
- [x] Confirm the application publishes separate API and web images.
- [x] Keep real environment files, credentials, and private keys unopened and out of tool output.
- [x] Verify Waterbase SSH access, K3s namespaces, Postgres/Redis services, Cloudflare Tunnel ownership, DNS zone, and deployment source of truth.

## Required decisions and setup

- [x] Confirm production FQDN `nexxo-payment-links.waterbase.io.vn`; Cloudflare Tunnel owns the public hostname route and TLS.
- [ ] Set both published GHCR packages to private after the first publish, then set `GHCR_PRIVATE_READY=true`.
- [ ] Verify the cluster pull Secret against both private packages before deployment.
- [x] Create an isolated PostgreSQL database/user and Redis ACL identity without changing shared service settings or exposing data ports.
- [x] Store app runtime values in isolated Kubernetes Secrets and reference them from both workloads. Vault is the source for some existing backend services, but this host has no authenticated Vault write path, so these values remain in the cluster Secrets for now.
- [x] Prepare the server-owned deployment script and Kubernetes resources for immutable API and web image references.
- [x] Document the GitHub Actions SSH secret contract. Configure the SSH credentials after installing the dedicated public key.
- [x] Add a `main`-only release workflow for format, lint, tests, typecheck, build, image push, and gated SSH deployment.

## Verify before completion

- [x] Validate workflow and deployment configuration syntax without revealing secret values.
- [x] Run format, lint, tests, typecheck, and build checks after the final edits.
- [x] Validate both Docker image builds and production Compose configuration. Verify the local FE-to-BE request through the Nginx `/api/health` proxy returns HTTP 200.
- [ ] Verify both image pushes, private image pulls, and the server-side deployment invocation from GitHub Actions.
- [ ] Confirm new pods are healthy, API/web probes pass, and the public Cloudflare Tunnel/TLS route matches the confirmed FQDN.
- [ ] Audit staged/tracked paths for environment/key files, confirm no secret values entered logs or Git, and record final evidence.
