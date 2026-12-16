<!-- nexxo-fp: 3c16ef06 -->
# Setup audit evidence

- Candidate code `1234567890123452` passes the Luhn check.
- Nx workspace contains `api` and `web` projects.
- Nx format check passed.
- Nx lint, Vitest, typecheck, and build tasks passed for both projects.
- Local Compose configuration parsed successfully. GitHub Actions runs the Nx checks and then builds, starts, and smoke-tests the full Docker Compose stack.
- Production Compose configuration parsed and then started successfully using temporary local-only dummy credentials and test ports. API, web, PostgreSQL, and password-protected Redis all passed healthchecks. The smoke stack and its test volumes were removed afterward.
- Local Docker Compose build and startup passed. PostgreSQL and Redis report healthy, API responds at `GET /api/health` with `{"status":"ok","service":"api"}`, and the web container reports healthy.
- Browser test loaded `http://localhost:4200`, showed the connected state and API health response, and had no console errors. A browser screenshot was captured and displayed in the conversation output. It is not stored as a binary file in this repository.
- Production deployment itself was not run. VPS and public routing details were not available.
- Security path audit inspected filenames and Git metadata only. No real `.env`, private-key, certificate, or credential file was present or tracked. Only placeholder `.env.example` templates are tracked. Real secret-file contents were not opened or printed. `.gitignore` now excludes common environment, key, certificate, and credential paths.
- Scope audit against the hiring brief: payment-link workflow and authentication remain intentionally unimplemented per the requested scaffold-only scope. A live deployed app remains pending VPS, registry, domain, and secret-management details. The current public repository and local/production Compose setup are ready for that next phase.
