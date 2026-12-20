// nexxo-fp: eab6e565
import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

const capacity = 4;

// Keep charge admission and its transaction independent of the ordinary pool.
// The transaction holds the intake lock until the attempt or rejection commits.
@Injectable()
export class PaymentAdmissionPool implements OnModuleDestroy {
  private readonly pool: DataSource;
  private opening?: Promise<DataSource>;
  private active = 0;

  constructor(db: DataSource) {
    if (db.options.type !== 'postgres') throw new Error('PostgreSQL required');
    this.pool = new DataSource({
      ...db.options,
      poolSize: capacity,
      extra: { ...db.options.extra, max: capacity, idleTimeoutMillis: 0 },
    });
  }

  private source(): Promise<DataSource> {
    if (!this.opening) {
      this.opening = this.pool.initialize().catch((error: unknown) => {
        this.opening = undefined;
        throw error;
      });
    }
    return this.opening;
  }

  async prepare(): Promise<void> {
    const db = await this.source();
    const runners = Array.from({ length: capacity }, () => db.createQueryRunner());
    try {
      // Reserve all connections before serving requests, avoiding a pool queue.
      for (const runner of runners) await runner.connect();
    } finally {
      await Promise.all(runners.map((runner) => runner.release()));
    }
  }

  async transaction<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
    // A queued request could expire before it obtains the intake lock. Reject
    // immediately so the caller can retry with its original idempotency key.
    if (this.active >= capacity) throw new ServiceUnavailableException('Vui lòng thử lại');
    this.active++;
    try {
      return await (await this.source()).transaction(work);
    } finally {
      this.active--;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.opening) {
      await this.opening;
      if (this.pool.isInitialized) await this.pool.destroy();
    }
  }
}
