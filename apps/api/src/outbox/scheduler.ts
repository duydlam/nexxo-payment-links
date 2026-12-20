// nexxo-fp: bc89146f
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import { redisOptions } from '../redis/redis-options';
import { settings } from '../config/payment-settings';
import { PaymentScan } from '../scan';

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
  const queue = new Queue('payments', opts);
  const worker = new Worker('payments', run, { ...opts, concurrency: 1 });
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
      'scan',
      { every: settings().intervalMs },
      { name: 'scan', opts: { removeOnComplete: 20, removeOnFail: 20 } },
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
