<!-- nexxo-fp: 5a1edfce -->

# Healthcheck, JWT context, and UI integration

- Tool and model: Codex / GPT-6.
- Task: Implement NestJS Terminus health checks for PostgreSQL and Redis, JWT auth with dummy request identity, and a local UI to exercise both flows using two parallel subagents.
- Files changed: API health/auth modules and tests, AppModule wiring, frontend UI and tests, local/production env templates, Docker build/Compose config, README, release configuration contract, and agent task logs.
- API behavior: `/api/health` reports PostgreSQL and Redis status through Terminus. `/api/health/live` is dependency-independent for Kubernetes liveness. `POST /api/auth/demo-token` issues a five-minute dummy JWT only when local demo auth is enabled and the environment is not production. Guarded `GET /api/auth/context` injects and returns only `sub`, `email`, and `role` through `CurrentUser` and `AuthService`.
- Verification: format, lint, typecheck, build, 13 API tests, 3 web tests, and production Compose config validation passed. Local Compose reports API, web, PostgreSQL, and Redis healthy. Live/readiness endpoints passed, and a real local token-to-protected-context request returned HTTP 200 without exposing the token.
- UI proof: the local React/MUI screen showed `database: up`, `redis: up`, and the protected dummy identity. Screenshot evidence was captured in the task conversation.
- Security/deployment: local demo JWT is disabled by default in production config. Production requires a unique `JWT_SECRET` in the Kubernetes runtime Secret and `AUTH_DEMO_ENABLED=false`. No production image was deployed because the current K3s runtime needs that secret provisioned first.
- No payment-link business behavior was added. No credential values were printed or committed.
