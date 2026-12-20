// nexxo-fp: 391f71a7
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';

import { settings } from '../config/payment-settings';
import { redisOptions } from '../redis/redis-options';

import {
  PAYMENT_QUEUE,
  PAYMENT_SCAN_JOB,
  SCAN_HISTORY_LIMIT,
  SCAN_CONCURRENCY,
} from './outbox.constants';
import { PaymentScan } from './payment-scan.service';

const logger = new Logger('PaymentScheduler');
export async function startScheduler(
  run: () => Promise<void>,
  namespace: string,
  config = new ConfigService(),
) {
  const opts = {
    prefix: namespace + 'nexxo',
    connection: {
      ...redisOptions(config),
      maxRetriesPerRequest: null,
    },
  };
  const queue = new Queue(PAYMENT_QUEUE, opts);
  const worker = new Worker(PAYMENT_QUEUE, run, { ...opts, concurrency: SCAN_CONCURRENCY });
  const logError = () => logger.error('Payment queue unavailable or scan failed');
  queue.on('error', logError);
  worker.on('error', logError);
  worker.on('failed', logError);
  const close = async () => {
    try {
      await worker.close();
    } finally {
      await queue.close();
    }
  };
  try {
    await queue.upsertJobScheduler(
      PAYMENT_SCAN_JOB,
      { every: settings().intervalMs },
      {
        name: PAYMENT_SCAN_JOB,
        opts: { removeOnComplete: SCAN_HISTORY_LIMIT, removeOnFail: SCAN_HISTORY_LIMIT },
      },
    );

    return { queue, worker, close };
  } catch (error) {
    await close();
    throw error;
  }
}

// Bootstrap starts only the worker process, after schema migrations finish.
@Injectable()
export class PaymentScheduler implements OnModuleDestroy {
  private running?: ReturnType<typeof startScheduler>;
  constructor(
    private readonly scan: PaymentScan,
    private readonly config: ConfigService,
  ) {}
  async start() {
    this.running ??= startScheduler(
      () => this.scan.run(),
      this.config.get<string>('REDIS_KEY_PREFIX', ''),
      this.config,
    );
    try {
      await this.running;
    } catch (error) {
      this.running = undefined;
      throw error;
    }
  }
  async onModuleDestroy() {
    const running = this.running;
    this.running = undefined;
    if (running) await (await running).close();
  }
}
