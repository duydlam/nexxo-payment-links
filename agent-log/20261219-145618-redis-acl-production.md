<!-- nexxo-fp: 3bb19943 -->

# Nexxo | Redis ACL and payment verification

19 December 2026 UTC · Codex / GPT-6 · Production c38f2dd

Verify access after restart without interrupting unrelated services. Check the worker, public checkout and merchant view. This log is the only repository addition for this task.

## VPS changes and operating limits

Installed the following root-owned files on Waterbase.

| Path                                                     | SHA-256                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------- |
| /opt/waterbase/deploy/nexxo-payment-links/restore-acl.sh | bc80d9ae27b30a186c9254bed793c141448ee6a467f5d2014c8d7309b8f75cdb |
| /etc/systemd/system/nexxo-redis-acl.service              | ca97c606329eef658c929019c416608cef9e121286fbc84451a7686c2222a503 |
| /etc/systemd/system/nexxo-redis-acl.timer                | 19d631d624fade6b229696f67260498aaa4d4b72de8c8c44e0d31f35d2b0f344 |

Redis 7.4.7 runs a single replica with AOF enabled and no external ACL file. Redis itself still loses runtime ACLs at startup. The enabled systemd timer checks 15 seconds after boot and 15 seconds after each completed run. It creates only the missing Nexxo identity. It leaves existing users and shared Redis settings alone. This is recovery with a potential access gap. Intentional removal of the identity requires stopping the timer first. Existing ACL drift requires manual review.

Recovery needs the Waterbase host, K3s, the current Nexxo API image and its existing Redis Secret. A short-lived non-serving pod uses a Kubernetes Secret reference when recovery is needed. No running application process is required. The verifier matched the live identity. Check systemctl status nexxo-redis-acl.timer and systemctl show nexxo-redis-acl.service -p Result -p ExecMainStatus. To suspend recovery, stop the timer and service. This does not revoke the live identity.

## Restart evidence

The isolated Redis pod used the same image, loopback binding, a disposable volume and synthetic authentication. A sentinel outside the Nexxo prefix survived. Four container restarts were exercised across manual and automatic recovery checks. The final container started at 14:47:24 UTC. The systemd journal recorded automatic restoration at 14:47:32 UTC. Post-restart login, PING and Lua execution succeeded. The command list, key patterns, flags, channel permissions and selector count matched production. GET outside the prefix, FLUSHALL and CONFIG GET were denied.

The shared Redis pod UID, process run ID and restart count stayed unchanged. Hardware reboot and live Redis failover were not performed. No unrelated application was exercised directly. The probe timer, probe service, test Redis and temporary bootstrap pods were removed. Final production timer state was enabled and active with service result success and exit code 0.

## Production checks

The public health endpoint returned ok with database and Redis up. API, web and worker each had one ready replica and zero container restarts. BullMQ completion timestamps advanced, its failed set was empty and the worker showed zero error or failed matches in the final six-minute log sample.

All 28 HTTPS requests returned expected outcomes, including session revocation, independent login, concurrent identical invoice and charge retries, conflicting payload, pending cancellation rejection, failed replay after success, zero amount, repeated cancellation and reconciliation. The zero invoice was paid and the cancelled invoice remained cancelled, both without attempts.

| Path                        | Method        | Result    | Processing seconds |
| --------------------------- | ------------- | --------- | -----------------: |
| USD 123.45 API              | Bank Transfer | failed    |               6.80 |
| Same link                   | E-Wallet      | succeeded |               6.20 |
| VND 86,000 Chrome Incognito | Card          | failed    |               5.58 |
| Same link                   | QR            | succeeded |               9.42 |

Read-only PostgreSQL checks confirmed one processed receipt per attempt, four provider jobs DONE and four timeout jobs SKIPPED. Both invoices ended paid. Chrome showed pending controls locked, failure on refresh, successful retry and the matching paid merchant row after refresh. The screenshot tool reconnected between attempts. Logout returned to the login screen. This run left one new test merchant and four mock invoices. No real money moved.

Screenshots in the evidence archive cover the failed checkout, successful retry and merchant dashboard.
