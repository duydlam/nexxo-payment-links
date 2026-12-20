// nexxo-fp: cedef150
import { HealthIndicatorService, TerminusModule } from '@nestjs/terminus';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { RedisService } from '../../src/redis/redis.service';
import { RedisHealthIndicator } from '../../src/health/redis.health-indicator';

describe('RedisHealthIndicator', () => {
  it('checks Redis with PING and applies a bounded timeout', async () => {
    const ping = vi.fn().mockResolvedValue(undefined);
    let attempt: (() => Promise<void>) | undefined;
    const healthAttempt = { withTimeout: vi.fn().mockReturnValue({ redis: { status: 'up' } }) };
    const indicators = {
      check: vi.fn().mockReturnValue({
        attempt: vi.fn((fn: () => Promise<void>) => {
          attempt = fn;
          return healthAttempt;
        }),
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        RedisHealthIndicator,
        { provide: HealthIndicatorService, useValue: indicators },
        { provide: RedisService, useValue: { ping } },
      ],
    }).compile();

    const result = module.get(RedisHealthIndicator).isHealthy();
    await attempt?.();

    expect(result).toEqual({ redis: { status: 'up' } });
    expect(indicators.check).toHaveBeenCalledWith('redis');
    expect(ping).toHaveBeenCalledTimes(1);
    expect(healthAttempt.withTimeout).toHaveBeenCalledWith(1000);
  });

  it('marks Redis down when PING fails', async () => {
    const ping = vi.fn().mockRejectedValue(new Error('connection unavailable'));
    const module = await Test.createTestingModule({
      imports: [TerminusModule],
      providers: [RedisHealthIndicator, { provide: RedisService, useValue: { ping } }],
    }).compile();

    const result = await module.get(RedisHealthIndicator).isHealthy();

    expect(result.redis.status).toBe('down');
    expect(ping).toHaveBeenCalledTimes(1);
  });
});
