// nexxo-fp: eb18bd0e
function integer(name: string, fallback: number, min = 1) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min)
    throw new Error('Invalid configuration for ' + name);
  return value;
}
export function settings() {
  return {
    linkTtlMs: integer('PAYMENT_LINK_TTL_MS', 600000),
    delayMs: integer('MOCK_PROVIDER_DELAY_MS', 5000, 0),
    timeoutMs: integer('PAYMENT_TIMEOUT_MS', 30000),
    intervalMs: integer('PAYMENT_SCAN_INTERVAL_MS', 5000),
    leaseMs: integer('OUTBOX_LEASE_MS', 15000),
    retries: integer('OUTBOX_MAX_RETRIES', 3, 0),
    backoffMs: integer('OUTBOX_BACKOFF_MS', 5000),
    backoffFactor: integer('OUTBOX_BACKOFF_FACTOR', 2),
    recoveries: integer('OUTBOX_MAX_RECOVERIES', 3),
    recoveryMs: integer('OUTBOX_RECOVERY_MS', 60000),
  };
}
