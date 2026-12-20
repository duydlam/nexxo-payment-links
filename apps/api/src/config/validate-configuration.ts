// nexxo-fp: f9ba42b7
import { validateCacheSettings } from '../cache/cache-settings';
import { JWT_TTL_CONFIG_KEY } from '../auth/auth.constants';
import { settings } from './payment-settings';

export function validateConfiguration(values: Record<string, unknown>) {
  settings(values);
  validateCacheSettings(values);
  for (const name of ['PORT', 'DB_PORT', 'REDIS_PORT', JWT_TTL_CONFIG_KEY, 'REDIS_DB']) {
    const raw = values[name];
    if (raw === undefined) continue;
    const value = Number(raw);
    const minimum = name === 'REDIS_DB' ? 0 : 1;
    if (
      !/^\d+$/.test(String(raw)) ||
      !Number.isSafeInteger(value) ||
      value < minimum ||
      (name.endsWith('PORT') && value > 65535)
    )
      throw new Error('Invalid configuration for ' + name);
  }
  if (typeof values.JWT_SECRET !== 'string' || !values.JWT_SECRET.trim())
    throw new Error('Invalid configuration for JWT_SECRET');
  return values;
}
