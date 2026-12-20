<!-- nexxo-fp: 9e64199c -->

# PR 1 production verification

Codex / GPT-6

Merge after green checks, wait for rollout and verify the main production flows with evidence.

- Both PR checks passed on d14ee9d. GitHub merged PR 1 as c38f2dd83a077204f57f58438fac887132e0f59f. [Main CI](https://github.com/duydlam/nexxo-payment-links/actions/runs/50498651232) and [release](https://github.com/duydlam/nexxo-payment-links/actions/runs/50498651315) succeeded.
- Only this log was added locally. On Waterbase installed prepare-worker.sh and worker.yaml from the release and wired deploy.sh to run the hook before rollout. Enabled Redis session and BullMQ commands for the existing Nexxo identity, checked denial outside its prefix and rolled the worker after resolving the sorted set permission. ACL persistence across Redis restarts remains unverified. No shared Redis restart.
- Migration completed. API, web and worker each reached 1/1 on the merge SHA. Database and Redis were up. The scheduler advanced. No worker errors in the last four minutes.
- A first API run stopped on a client-side GET body error after registration, login and one logout. Fixed the in-memory check and passed all 28 HTTP requests with a fresh test account. Verified independent sessions, revocation, concurrent create and charge replay, mismatch and pending conflicts, USD failure and retry, old attempt replay after paid, zero VND, repeated cancellation and empty reconciliation.
- Chrome T30 passed. Registered a test merchant, created 325,000 VND, copied link into Incognito, failed Card and manually refreshed, switched to QR Code and succeeded. Both views showed paid after refresh. Logged out. Read-only PostgreSQL verification showed two attempts, one processed receipt per attempt, both provider jobs DONE and both timeouts SKIPPED.
- Three synthetic accounts and four invoices remain in production. No live payments. Screenshots in Downloads named nexxo-prod-c38f2dd-failed.png, nexxo-prod-c38f2dd-paid.png and nexxo-prod-c38f2dd-merchant.png were visually checked.
