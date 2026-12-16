<!-- nexxo-fp: b3567f9b -->

# Release workflow scaffold

- Tool and model: Codex / GPT-6.
- Task: add a `main`-branch release workflow that checks quality, publishes immutable API and web images to GHCR, and invokes the server-side deploy script over SSH.
- Files changed: `.github/workflows/release.yml`, `docs/RELEASE_SECRETS.md`, and this task log.
- Workflow contract: API image argument first, web image argument second. Images use commit-SHA tags. Actions uses the built-in `GITHUB_TOKEN` for publishing. The Waterbase SSH key is supplied to `ssh-agent` and the SSH deploy runs in the same workflow step so the agent socket remains available. Database and Redis values never pass through Actions. Private GHCR pull access is provisioned out of band on the server as the `ghcr-pull` Kubernetes image-pull Secret.
- Infra confirmation: `/opt/waterbase/deploy/nexxo-payment-links/deploy.sh` takes API ref first and web ref second. Production deployment remains gated by `WATERBASE_PRODUCTION_READY` until SSH secrets, the private pull Secret, and ingress/TLS are verified.
- Verification: `actionlint .github/workflows/release.yml`, Prettier check, and `git diff --check` passed.
- Pending: Waterbase SSH secrets and the K3s image-pull Secret are not configured by this task. The readiness variable must remain unset until infra setup is complete.
