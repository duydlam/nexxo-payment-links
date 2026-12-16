<!-- nexxo-fp: 045afdee -->

# Nexxo Payment Links technical test — platform scaffold

This repository is released under the MIT License in `LICENSE`. It contains the platform foundation for a small fintech app. The selected topic is Payment Links, while all payment-link, invoice, merchant, authentication, and money-movement behavior is intentionally left unimplemented.

## Stack

- Nx integrated monorepo with `apps/api` and `apps/web`
- NestJS REST API with global request validation, TypeORM/PostgreSQL wiring, and an ioredis Redis client
- React, MUI, and Axios frontend
- Dockerfiles for both apps and Docker Compose for PostgreSQL, Redis, API, and web
- pnpm, ESLint with typescript-eslint, Prettier, commitlint, lint-staged, and Husky
- GitHub Actions checks for formatting, lint, tests, typechecks, and production builds

## Start locally

Prerequisites are Docker with Compose v2. `docker compose up --build` starts the stack. Open <http://localhost:4200>. The page calls `GET http://localhost:3000/api/health` through Axios and displays the API response. PostgreSQL and Redis use static local-only values in `compose.yaml` and persistent named volumes.

To run the apps from the host instead, copy `apps/api/.env.example` to `apps/api/.env` and `apps/web/.env.example` to `apps/web/.env`, start the data services with `docker compose up -d postgres redis`, then use `pnpm nx serve api` and `pnpm nx dev web` in separate terminals. Each app loads its own dotenv file. The repository-root `.env` is also accepted as a shared fallback by both apps.

## Checks

```sh
pnpm install --frozen-lockfile
pnpm nx format:check --all
pnpm nx run-many -t lint test typecheck build
```

Commit hooks format and lint staged files and validate conventional commit messages. Nx/Vitest tests only cover the starter API health response and the frontend shell. They do not evaluate payment correctness or authentication.

## Production configuration

`compose.production.yaml` builds the same two app images and adds PostgreSQL and password-protected Redis with persistent volumes. Copy `.env.production.example` to `.env.production`, replace every placeholder with unique secrets and real public URLs, then run `docker compose --env-file .env.production -f compose.production.yaml up --build -d` on the target host. The web URL is served on `WEB_PORT` and the API must be reachable at `VITE_API_BASE_URL`.

This is a portable container configuration. It does not configure a VPS, image registry, domain, TLS/reverse proxy, backups, monitoring, or production secrets management. Those require the hosting details. `postgres:latest` is used to meet the requested stable-latest setup. Pin a tested Postgres major before operating a persistent production database.

## Decisions and limitations

- TSLint is deprecated and incompatible with the current TypeScript/Nx stack. This scaffold uses ESLint and typescript-eslint.
- TypeORM schema synchronization and automatic migrations are disabled. No application entities or migrations are included.
- The API enables Nest `ValidationPipe` with transformation, whitelisting, and rejection of unexpected fields.
- Redis is connected at API startup. No application cache policy is implemented yet.
- `.env.production.example` contains placeholders only. Never commit real `.env` files.
- No authentication, money model, payment provider, idempotency, audit ledger, or payment workflow is included.

## Agent instructions and evaluation

`AGENTS.md` contains the candidate code and file fingerprint, task log, and commit-message rules required by the brief. `agent-log/` records setup work. The first human step-in was choosing a portable production Compose layout while leaving VPS deployment unset because no host, registry, or domain was supplied. `docs/SETUP_CHECKLIST.md` tracks the setup audit.
