// nexxo-fp: e6f6088d
import { describe, expect, it } from 'vitest';
import { validateConfiguration } from '../../src/config/validate-configuration';
import { settings } from '../../src/config/payment-settings';

describe('runtime configuration', () => {
  const valid = { JWT_SECRET: 'synthetic-test-value' };
  it.each([
    ['JWT_TTL_SECONDS', '0'],
    ['JWT_TTL_SECONDS', '1.5'],
    ['JWT_SECRET', ' '],
    ['PORT', '65536'],
    ['REDIS_DB', '-1'],
    ['REDIS_PORT', '0'],
    ['DB_PORT', 'junk'],
    ['OUTBOX_BACKOFF_FACTOR', '0'],
  ])('rejects invalid %s before startup', (name, value) => {
    expect(() => validateConfiguration({ ...valid, [name]: value })).toThrow(
      'Invalid configuration for ' + name,
    );
  });
  it('validates the same zero and default values used by workers', () => {
    const values = validateConfiguration({
      ...valid,
      MOCK_PROVIDER_DELAY_MS: '0',
      OUTBOX_MAX_RETRIES: '0',
      REDIS_DB: '0',
    });
    expect(settings(values)).toMatchObject({ delayMs: 0, retries: 0, intervalMs: 5000 });
  });
});
