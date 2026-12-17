<!-- nexxo-fp: de420277 -->

# VPS connectivity audit

- Tool and model: Codex / GPT-6.
- Task: Read-only audit of production K3s workloads and API-to-PostgreSQL/Redis connectivity.
- Files changed: this audit log only. No application, Kubernetes, database, Redis, or DNS settings were changed.
- Kubernetes: API and web Deployments each Ready 1/1. Both pods Running with zero restarts. Services have live endpoints.
- Backend to PostgreSQL: connection from the API pod succeeded and `SELECT 1` passed.
- Backend to Redis: connection from the API pod succeeded and `PING` returned PONG.
- Public path: HTTPS frontend responds and `/api/health` returns `{"status":"ok","service":"api"}`.
- Observed caveats: Redis ACL denies `INFO`, producing one non-blocking ioredis ready-check warning while PING succeeds. Kubernetes readiness and liveness currently use the static `/api/health` endpoint, which does not itself test database connectivity.
- Security: connection values were not printed or written to this log.
