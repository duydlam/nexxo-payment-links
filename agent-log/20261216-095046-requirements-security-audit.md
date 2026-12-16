<!-- nexxo-fp: 6df702f1 -->

# Requirements and secret-handling audit

- Tool and model: Codex / GPT-6.
- Task: re-audit the scaffold against the hiring brief, add the requested Core Principles and prevent accidental reading or publication of real environment and key files.
- Files changed: `AGENTS.md`, `.gitignore`, `docs/SETUP_CHECKLIST.md`, `evidence/SETUP_AUDIT.md`, and this task log.
- Scope findings: the platform setup is complete. Payment-link behavior and authentication remain intentionally out of scope as requested. Live deployment remains pending VPS, domain, registry, and secret-management details. README states these limitations.
- Security audit: checked tracked and untracked sensitive-path filenames without opening real environment or key files. Only four `.env.example` templates were present. A redacted check of those templates detected no non-placeholder secret-like values. Added ignore rules for real env, SSH, cloud credential, private-key, certificate, and service-account paths.
- Verification: format, lint, tests, typecheck, and build passed. Ignore-pattern checks passed, as did local and production Compose configuration validation. Existing live local smoke checks still returned a healthy API response and web document. GitHub Actions previously passed the same application setup and Compose smoke test on commit `4ca70bc4fb05188b21c46eee14e2d3a69602da8a`.
