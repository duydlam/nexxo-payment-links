<!-- nexxo-fp: e1efa391 -->

# Waterbase infra bootstrap

- Tool and model: Codex / GPT-6.
- Task: inspect Waterbase K3s/data services, provision isolated Payment Links DB/Redis scope, and prepare the server-side release script and restricted SSH deploy user without rolling out the application.
- Server source of truth: `/opt/waterbase/deploy/nexxo-payment-links/deploy.sh`. API image is argument one and web image is argument two. The script validates immutable GHCR SHA tags, applies API/web Deployments and Services in `prod`, references K8s runtime secrets and `ghcr-pull`, and waits for rollouts. It contains no Ingress. Cloudflare Tunnel route must target `http://nexxo-payment-links-web.prod.svc.cluster.local:80` for `nexxo-payment-links.waterbase.io.vn`; its configuration is remote-managed and was not changed.
- Database: created PostgreSQL database and role `nexxo_payment_links` in the existing `prod-data` PostgreSQL service. Connection fields are held only in `prod/nexxo-payment-links-runtime`.
- Redis: created ACL user `nexxo_payment_links` restricted to key pattern `~nexxo-payment-links:*`, with `PING` and `CLIENT SETINFO` allowed for the current starter client. Password and connection settings are held only in `prod/nexxo-payment-links-redis`.
- SSH deploy account: created `nexxo-deploy` with an empty `authorized_keys`, and limited passwordless sudo to `/usr/local/sbin/nexxo-payment-links-deploy`, a root-owned wrapper. The wrapper calls the server script. No key was installed.
- Verification: inspected cluster/namespace/service/workload metadata and secret names only. Verified PostgreSQL local admin access without outputting credentials, Redis ACL probe returned PONG using an in-memory credential, K8s Secret names and key names, script shell syntax, sudoers syntax, and wrapper rejection of invalid image arguments before apply. No application rollout was run.
- Outstanding: GitHub Actions SSH public key is not installed; GHCR pull secret exists by name but has not been validated against these new packages; Cloudflare remote Tunnel hostname route has not been added; package images must exist before pull validation and release deployment.
