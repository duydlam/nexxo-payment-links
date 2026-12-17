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
- [x] Set both published GHCR packages to private after the first publish and verify K3s authenticated pulls for both images using the existing read-only pull Secret.
- [x] Create an isolated PostgreSQL database/user and Redis ACL identity without changing shared service settings or exposing data ports.
- [x] Store app runtime values in isolated Kubernetes Secrets and reference them from both workloads. Vault is the source for some existing backend services, but this host has no authenticated Vault write path, so these values remain in the cluster Secrets for now.
- [x] Prepare the server-owned deployment script and Kubernetes resources for immutable API and web image references.
- [x] Document the GitHub Actions SSH secret contract. Install a dedicated deploy key for the restricted account and save its private half and pinned host key as GitHub Actions secrets without printing either value.
- [x] Add a `main`-only release workflow for format, lint, tests, typecheck, build, image push, and gated SSH deployment.

## Verify before completion

- [x] Validate workflow and deployment configuration syntax without revealing secret values. Verify the restricted SSH wrapper rejects invalid image references without applying resources.
- [x] Run format, lint, tests, typecheck, and build checks after the final edits.
- [x] Validate both Docker image builds and production Compose configuration. Verify the local FE-to-BE request through the Nginx `/api/health` proxy returns HTTP 200.
- [x] Verify both immutable image pushes and the server-side deployment invocation from GitHub Actions. Release run #3 succeeded for commit `1b9604b` after the private-image pull test.
- [x] Confirm API/web pods are healthy, API/web probes pass, FE-to-BE `/api/health` succeeds through Nginx, and public HTTPS route `nexxo-payment-links.waterbase.io.vn` reaches the web Service through Cloudflare Tunnel.
- [x] Audit changed paths for environment/key files, confirm no secret values entered logs or Git, and record final evidence.
