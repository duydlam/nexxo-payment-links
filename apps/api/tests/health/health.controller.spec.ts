// nexxo-fp: a5ac4d41
import { HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { HealthController } from '../../src/health/health.controller';
import { RedisHealthIndicator } from '../../src/health/redis.health-indicator';

describe('HealthController', () => {
  it('reports process liveness without checking dependencies', () => {
    const controller = new HealthController(
      {} as HealthCheckService,
      {} as TypeOrmHealthIndicator,
      {} as RedisHealthIndicator,
    );

    expect(controller.live()).toEqual({ status: 'ok', service: 'api' });
  });

  it('checks PostgreSQL and Redis and returns their component statuses', async () => {
    const databaseAttempt = {
      withTimeout: vi.fn().mockReturnValue({ database: { status: 'up' } }),
    };
    const database = { pingCheck: vi.fn().mockReturnValue(databaseAttempt) };
    const redisResult = { redis: { status: 'up' } };
    const redis = { isHealthy: vi.fn().mockReturnValue(redisResult) };
    const health = {
      check: vi.fn(async (indicators: Array<() => Record<string, { status: string }>>) => {
        const [databaseStatus, redisStatus] = indicators.map((indicator) => indicator());
        return {
          status: 'ok',
          info: { ...databaseStatus, ...redisStatus },
          error: {},
          details: { ...databaseStatus, ...redisStatus },
        };
      }),
    };
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: HealthCheckService, useValue: health },
        { provide: TypeOrmHealthIndicator, useValue: database },
        { provide: RedisHealthIndicator, useValue: redis },
      ],
    }).compile();

    const response = await module.get(HealthController).check();

    expect(response).toMatchObject({
      status: 'ok',
      info: { database: { status: 'up' }, redis: { status: 'up' } },
    });
    expect(database.pingCheck).toHaveBeenCalledWith('database');
    expect(databaseAttempt.withTimeout).toHaveBeenCalledWith(1000);
    expect(redis.isHealthy).toHaveBeenCalledTimes(1);
  });
});
