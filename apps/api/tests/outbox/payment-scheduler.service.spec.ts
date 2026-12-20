// nexxo-fp: da4e5684
import { paymentSettings, settings } from '../../src/config/payment-settings';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { beforeEach, expect, it, vi } from 'vitest';
import { PaymentScan } from '../../src/outbox/payment-scan.service';
import { PaymentScheduler } from '../../src/outbox/payment-scheduler.service';

const jobs = vi.hoisted(() => ({
  schedule: vi.fn(),
  workerClose: vi.fn(),
  queueClose: vi.fn(),
  worker: vi.fn(),
}));
vi.mock('bullmq', () => ({
  Queue: class {
    on = vi.fn();
    upsertJobScheduler = jobs.schedule;
    close = jobs.queueClose;
  },
  Worker: class {
    on = vi.fn();
    close = jobs.workerClose;
    constructor(...args: unknown[]) {
      jobs.worker(...args);
    }
  },
}));
beforeEach(() => vi.resetAllMocks());

async function setup() {
  const run = vi.fn().mockResolvedValue(undefined);
  const app = await Test.createTestingModule({
    providers: [
      { provide: paymentSettings.KEY, useFactory: () => settings() },
      PaymentScheduler,
      { provide: PaymentScan, useValue: { run } },
      {
        provide: ConfigService,
        useValue: new ConfigService({ REDIS_KEY_PREFIX: 'fixture:', REDIS_DB: '1' }),
      },
    ],
  }).compile();
  await app.init();
  return { app, scheduler: app.get(PaymentScheduler), run };
}
it('keeps the HTTP process idle, shares a single worker start and closes in order', async () => {
  const { app, scheduler, run } = await setup();
  expect(jobs.worker).not.toHaveBeenCalled();
  await Promise.all([scheduler.start(), scheduler.start()]);
  expect(jobs.schedule).toHaveBeenCalledOnce();
  expect(jobs.worker).toHaveBeenCalledExactlyOnceWith(
    'payments',
    expect.any(Function),
    expect.objectContaining({
      concurrency: 1,
      prefix: 'fixture:nexxo',
      connection: expect.objectContaining({ db: 1 }),
    }),
  );
  await jobs.worker.mock.calls[0][1]();
  expect(run).toHaveBeenCalledOnce();
  await app.close();
  expect(jobs.workerClose).toHaveBeenCalledBefore(jobs.queueClose);
  expect(jobs.queueClose).toHaveBeenCalledOnce();
});
it('cleans both handles on a scheduler startup failure and permits a fresh start', async () => {
  const { app, scheduler } = await setup();
  jobs.schedule.mockRejectedValueOnce(new Error('offline'));
  await expect(scheduler.start()).rejects.toThrow('offline');
  expect(jobs.queueClose).toHaveBeenCalledOnce();
  expect(jobs.workerClose).toHaveBeenCalledOnce();
  await scheduler.start();
  await app.close();
  expect(jobs.queueClose).toHaveBeenCalledTimes(2);
  expect(jobs.workerClose).toHaveBeenCalledTimes(2);
});
