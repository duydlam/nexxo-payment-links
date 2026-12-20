// nexxo-fp: b2dac1f6
import type { ConfigService } from '@nestjs/config';

const defaults = {
  PUBLIC_PAYMENT_LINK_CACHE_TTL_SECONDS: 604800,
  PUBLIC_PAYMENT_LINK_NEGATIVE_CACHE_TTL_SECONDS: 30,
  IDEMPOTENCY_CACHE_TTL_SECONDS: 86400,
  REDIS_CACHE_TIMEOUT_MS: 50,
} as const;

function positive(name: keyof typeof defaults, raw: unknown) {
  const value = Number(raw ?? defaults[name]);
  if (
    !/^\d+$/.test(String(raw ?? defaults[name])) ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 2147483647
  )
    throw new Error('Invalid configuration for ' + name);
  return value;
}

export const cacheSettings = (config: ConfigService) => {
  const read = (name: keyof typeof defaults) => positive(name, config.get(name));
  return {
    publicTtl: read('PUBLIC_PAYMENT_LINK_CACHE_TTL_SECONDS'),
    negativeTtl: read('PUBLIC_PAYMENT_LINK_NEGATIVE_CACHE_TTL_SECONDS'),
    idempotencyTtl: read('IDEMPOTENCY_CACHE_TTL_SECONDS'),
    timeoutMs: read('REDIS_CACHE_TIMEOUT_MS'),
  };
};

export function validateCacheSettings(values: Record<string, unknown>) {
  for (const name of Object.keys(defaults) as (keyof typeof defaults)[])
    positive(name, values[name]);
}
