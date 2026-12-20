// nexxo-fp: eb18bd0e
import { registerAs } from '@nestjs/config';

function integer(config: Record<string, unknown>, name: string, fallback: number, min = 1) {
  const value = Number(config[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min)
    throw new Error('Invalid configuration for ' + name);
  return value;
}
export function settings(config: Record<string, unknown> = process.env) {
  return {
    linkTtlMs: integer(config, 'PAYMENT_LINK_TTL_MS', 600000),
    delayMs: integer(config, 'MOCK_PROVIDER_DELAY_MS', 5000, 0),
    timeoutMs: integer(config, 'PAYMENT_TIMEOUT_MS', 30000),
    intervalMs: integer(config, 'PAYMENT_SCAN_INTERVAL_MS', 5000),
    leaseMs: integer(config, 'OUTBOX_LEASE_MS', 15000),
    retries: integer(config, 'OUTBOX_MAX_RETRIES', 3, 0),
    backoffMs: integer(config, 'OUTBOX_BACKOFF_MS', 5000),
    backoffFactor: integer(config, 'OUTBOX_BACKOFF_FACTOR', 2),
    recoveries: integer(config, 'OUTBOX_MAX_RECOVERIES', 3),
    recoveryMs: integer(config, 'OUTBOX_RECOVERY_MS', 60000),
  };
}

export type PaymentSettings = Readonly<ReturnType<typeof settings>>;
export const paymentSettings = registerAs('payment', () => Object.freeze(settings()));
