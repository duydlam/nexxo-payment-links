<!-- nexxo-fp: 1fd1932f -->

# Production verification for 78f709c and CI for c77cd56

Codex / GPT-6. Check both CI runs, wait for Release, verify API, web, worker and Redis ACL. Only this task log was added locally. No production configuration or business data changed.

- [CI for 78f709c](https://github.com/duydlam/nexxo-payment-links/actions/runs/50656102553) passed on attempt 2. The first attempt timed out at 5 seconds on the web network disconnect test for invoice retry after reload. Reran the failed job on the same SHA. All four retry variants passed in three local runs. The original timeout was not reproduced and its cause remains unconfirmed.
- [CI for c77cd56](https://github.com/duydlam/nexxo-payment-links/actions/runs/50656136263) passed on attempt 1. The release workflow returned zero runs for this log-only commit.
- [Release](https://github.com/duydlam/nexxo-payment-links/actions/runs/50656102578) succeeded at 17:28:59 UTC on 20 December 2026. Migration completed 1/1. At 17:29:26 and 17:30:11 API, web and worker had one ready updated replica each, zero restarts and image SHA 78f709c38b804f01ce22c8c0958345822cf03159.
- Public liveness returned 200. Readiness reported database and Redis up. Chrome 159 headless rendered login, registration and two visits to a synthetic invalid link with no charge controls. The API logged one public miss, one store and one hit, with no fallback or error. Negative TTL measured 22 seconds in DB 1 before expiring. The entry was absent in DB 0 throughout.
- BullMQ DB 1 had one scheduler, zero failed jobs and latest completion advanced from 1797787764137 to 1797787809153. Worker logs showed no errors. No payment was created.
- ACL dry runs allowed scoped MGET, GET, SET EX NX, DEL, EXISTS and SELECT 1. Mixed-prefix MGET and CONFIG GET were denied. The restoration timer remained active and enabled, service status was successful and the script checksum matched the previously verified version. Shared Redis was not restarted.
