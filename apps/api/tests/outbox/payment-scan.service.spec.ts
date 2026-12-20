// nexxo-fp: e123f73e
import { randomBytes, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { settings } from '../../src/config/payment-settings';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../src/redis/redis.service';
import { redisDatabase } from '../../src/redis/redis-options';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { PaymentService } from '../../src/payment/payment.service';
import { MockProviderService } from '../../src/payment/provider/mock-provider.service';
import { integration, testDb, testPayments } from '../testing';
import { OutboxRepository } from '../../src/outbox/outbox.repository';
import { startScheduler } from '../../src/outbox/payment-scheduler.service';
import { PaymentScan } from '../../src/outbox/payment-scan.service';

integration('Outbox leases and recovery', () => {
  let db: DataSource, scan: PaymentScan, service: PaymentService;
  beforeAll(async () => {
    db = await testDb();
    service = testPayments(db, new MockProviderService(db));
    scan = new PaymentScan(new OutboxRepository(db), service);
  });
  afterAll(async () => {
    await db?.destroy();
  });

  async function create() {
    const token = randomBytes(32).toString('hex');
    const [{ id }] = await db.query(
      `WITH m AS (INSERT INTO merchants(email,display_name,password_hash) VALUES($1,'Demo','unused') RETURNING id)
 INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at)
 SELECT id,$2,'Demo',125,'USD','unpaid',now()+interval '1 hour' FROM m RETURNING id`,
      [randomUUID() + '@example.test', token],
    );
    await service.charge(token, randomUUID(), { method: 'qr', outcome: 'success' });
    const [attempt] = await db.query('SELECT id FROM attempts WHERE invoice_id=$1', [id]);
    await db.query(
      "UPDATE outbox SET due_at=now()-interval '1 second' WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'",
      [attempt.id],
    );
    return { id, attemptId: attempt.id };
  }
  async function expire(id: string) {
    await db.query('UPDATE outbox SET locked_until=now(),due_at=now() WHERE id=$1', [id]);
  }
  async function row(id: string) {
    return (
      await db.query(
        'SELECT status,retries,claim_id,extract(epoch from due_at-now())::float8 seconds FROM outbox WHERE id=$1',
        [id],
      )
    )[0];
  }
  it('allows one claim and rejects stale writes before and after takeover, including the final crash', async () => {
    const { attemptId } = await create();
    const claims = (await Promise.all([scan.claim(), scan.claim()])).flat();
    expect(claims).toHaveLength(1);
    const [first] = claims;
    await expire(first.id);
    await service.handle(first);
    await scan.fail(first, 'stale');
    expect((await row(first.id)).status).toBe('PROCESSING');
    const [second] = await scan.claim();
    expect(second.retries).toBe(1);
    expect(second.claim_id).not.toBe(first.claim_id);
    await service.handle(first);
    expect(
      await db.query('SELECT 1 FROM mock_charges WHERE attempt_id=$1', [attemptId]),
    ).toHaveLength(0);
    await scan.fail(second, 'test failure');
    const queued = await row(second.id);
    expect(queued.status).toBe('RETRY');
    expect(queued.seconds).toBeGreaterThan(8);
    expect(queued.seconds).toBeLessThanOrEqual(10);
    await expire(second.id);
    const [third] = await scan.claim();
    expect(third.retries).toBe(2);
    await expire(third.id);
    const [fourth] = await scan.claim();
    expect(fourth.retries).toBe(3);
    await expire(fourth.id);
    expect(await scan.claim()).toHaveLength(0);
    expect(await row(first.id)).toMatchObject({ status: 'FAILED', retries: 3, claim_id: null });
  });
  it('backs off 5/10/20s, skips locked rows and never charges on a failed transaction', async () => {
    const { attemptId } = await create();
    const runner = db.createQueryRunner();
    await runner.startTransaction();
    try {
      await runner.query('SELECT id FROM outbox WHERE attempt_id=$1 FOR UPDATE', [attemptId]);
      expect(await scan.claim()).toHaveLength(0);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
    for (const [retry, delay] of [5, 10, 20, 0].entries()) {
      const [job] = await scan.claim();
      expect(job.retries).toBe(retry);
      await scan.fail(job, 'Technical failure');
      const result = await row(job.id);
      if (delay) {
        expect(result.seconds).toBeGreaterThan(delay - 2);
        expect(result.seconds).toBeLessThanOrEqual(delay);
        await expire(job.id);
      } else expect(result.status).toBe('FAILED');
    }
  });
  it.each([true, false])(
    'recovers from the later failure, never from the first alone, succeeds=%s',
    async (ok) => {
      const { attemptId, id } = await create();
      await service.receive(attemptId, randomUUID(), 'success', new Date());
      await db.query(
        `UPDATE outbox SET status='FAILED',last_error='test',
 failed_at=now()-CASE WHEN kind='PAYMENT_TIMEOUT' THEN interval '55 seconds' ELSE interval '85 seconds' END WHERE attempt_id=$1`,
        [attemptId],
      );
      const recover = vi.spyOn(service, 'recover');
      try {
        await scan.run();
        expect(recover).not.toHaveBeenCalled();
        if (!ok) recover.mockRejectedValue(new Error('failure'));
        for (let i = 0; i < 4; i++) {
          await db.query(
            "UPDATE outbox SET failed_at=failed_at-interval '60 seconds',recover_at=now()-interval '1 second' WHERE attempt_id=$1",
            [attemptId],
          );
          await Promise.all([scan.recoverDue(), scan.recoverDue()]);
        }
        expect(recover).toHaveBeenCalledTimes(ok ? 1 : 3);
        await service.refresh(id);
        const [invoice] = await db.query('SELECT status FROM invoices WHERE id=$1', [id]);
        expect(invoice.status).toBe(ok ? 'paid' : 'pending');
        const jobs = await db.query(
          'SELECT status,last_error FROM outbox WHERE attempt_id=$1 ORDER BY kind',
          [attemptId],
        );
        expect(jobs.map((j: { status: string }) => j.status)).toEqual(
          ok ? ['RECOVERED', 'SKIPPED'] : ['FAILED', 'FAILED'],
        );
        expect(jobs[0].last_error).toBe(ok ? 'test' : 'Error');
      } finally {
        recover.mockRestore();
      }
    },
  );
  it('sweeps expired links without a visitor and reconciles a stored late receipt only once', async () => {
    const { id, attemptId } = await create();
    await db.query("UPDATE attempts SET timeout_at=now()-interval '1 second' WHERE id=$1", [
      attemptId,
    ]);
    await db.query(
      "UPDATE outbox SET status='FAILED',failed_at=now()-interval '61 seconds' WHERE attempt_id=$1",
      [attemptId],
    );
    await service.refresh(id);
    await service.receive(attemptId, 'late', 'success', new Date());
    await db.query('UPDATE invoices SET expires_at=now() WHERE id=$1', [id]);
    await Promise.all([scan.run(), scan.run()]);
    expect((await db.query('SELECT status FROM invoices WHERE id=$1', [id]))[0].status).toBe(
      'expired',
    );
    expect(
      await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [attemptId]),
    ).toEqual([{ reason: 'Late Success' }]);
    expect(
      (await db.query('SELECT status FROM outbox WHERE attempt_id=$1', [attemptId])).every(
        (r: { status: string }) => r.status === 'RECOVERED',
      ),
    ).toBe(true);
  });
  it('reuses the same provider charge after a worker dies before persisting receipt', async () => {
    const { attemptId, id } = await create();
    const [job] = await scan.claim();
    const provider = new MockProviderService(db);
    await provider.prepareCharge(attemptId, 'success');
    const initial = await provider.result(db.manager, attemptId);
    await expire(job.id);
    await scan.run();
    expect(
      await db.query('SELECT transaction_id FROM mock_charges WHERE attempt_id=$1', [attemptId]),
    ).toEqual([{ transaction_id: initial.transactionId }]);
    expect((await db.query('SELECT status FROM invoices WHERE id=$1', [id]))[0].status).toBe(
      'paid',
    );
  });
  it('reconciles an unprocessed post-terminal success through concurrent scan retries', async () => {
    const { attemptId } = await create();
    await service.handle((await scan.claim())[0]);
    await db.query(
      `INSERT INTO receipts(attempt_id,transaction_id,outcome,received_at)
       VALUES($1,'late-success','success',now())`,
      [attemptId],
    );
    const recover = vi.spyOn(service, 'recover');
    recover.mockRejectedValueOnce(new Error('temporary settlement failure'));
    await Promise.all([scan.recoverDue(), scan.recoverDue()]);
    expect(recover).toHaveBeenCalledTimes(1);
    expect(
      await db.query(
        "SELECT processed_at FROM receipts WHERE attempt_id=$1 AND transaction_id='late-success'",
        [attemptId],
      ),
    ).toEqual([{ processed_at: null }]);

    await db.query(
      "UPDATE outbox SET recover_at=now()-interval '1 second' WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'",
      [attemptId],
    );
    recover.mockRestore();
    await Promise.all([scan.recoverDue(), scan.recoverDue()]);
    expect(
      await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [attemptId]),
    ).toEqual([{ reason: 'Potential Duplicate Payment' }]);
    expect(
      await db.query(
        "SELECT status FROM outbox WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'",
        [attemptId],
      ),
    ).toEqual([{ status: 'RECOVERED' }]);
  });
  it('records a success following failure with the same transaction only once on actual ticks', async () => {
    const { attemptId, id } = await create();
    await db.query("UPDATE attempts SET outcome='fail' WHERE id=$1", [attemptId]);
    await scan.run();
    const [{ transaction_id: transactionId, status }] = await db.query(
      'SELECT transaction_id,status FROM attempts WHERE id=$1',
      [attemptId],
    );
    expect(status).toBe('failed');
    for (const outcome of ['fail', 'success', 'success'] as const) {
      await service.receive(attemptId, transactionId, outcome, new Date());
      await scan.run();
    }
    expect(
      await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [attemptId]),
    ).toEqual([{ reason: 'Late Success' }]);
    expect(
      await db.query(
        "SELECT reason FROM audit_events WHERE attempt_id=$1 AND event='PROVIDER_RECEIPT' ORDER BY id",
        [attemptId],
      ),
    ).toEqual(
      ['provider_result', 'duplicate_receipt', 'Late Success', 'duplicate_receipt'].map(
        (reason) => ({ reason }),
      ),
    );
    expect(await db.query('SELECT status FROM invoices WHERE id=$1', [id])).toEqual([
      { status: 'unpaid' },
    ]);
  });
  it('orders stored terminal receipts by received time then sequence in the scan path', async () => {
    const { attemptId } = await create();
    await service.handle((await scan.claim())[0]);
    const [{ finished_at: finishedAt }] = await db.query(
      'SELECT finished_at FROM attempts WHERE id=$1',
      [attemptId],
    );
    await db.query(
      `INSERT INTO receipts(attempt_id,transaction_id,outcome,received_at)
       VALUES($1,'transaction-x','fail',$2),($1,'transaction-x','success',$2)`,
      [attemptId, new Date(finishedAt.getTime() + 1000)],
    );
    await scan.recoverDue();
    expect(
      await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [attemptId]),
    ).toEqual([{ reason: 'Potential Duplicate Payment' }]);
    expect(
      await db.query(
        "SELECT reason FROM audit_events WHERE attempt_id=$1 AND event='PROVIDER_RECEIPT' ORDER BY id",
        [attemptId],
      ),
    ).toEqual([
      { reason: 'provider_result' },
      { reason: 'provider_result' },
      { reason: 'Potential Duplicate Payment' },
    ]);
  });
  it('deduplicates repeated terminal receipts in concurrent scans', async () => {
    const { attemptId } = await create();
    await service.handle((await scan.claim())[0]);
    const [{ finished_at: finishedAt }] = await db.query(
      'SELECT finished_at FROM attempts WHERE id=$1',
      [attemptId],
    );
    await db.query(
      `INSERT INTO receipts(attempt_id,transaction_id,outcome,received_at)
       VALUES($1,'transaction-x','success',$2),($1,'transaction-x','success',$2)`,
      [attemptId, new Date(finishedAt.getTime() + 1000)],
    );
    await Promise.all([scan.recoverDue(), scan.recoverDue()]);
    expect(
      await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [attemptId]),
    ).toEqual([{ reason: 'Potential Duplicate Payment' }]);
    expect(
      await db.query(
        "SELECT reason FROM audit_events WHERE attempt_id=$1 AND event='PROVIDER_RECEIPT' ORDER BY id",
        [attemptId],
      ),
    ).toEqual([
      { reason: 'provider_result' },
      { reason: 'Potential Duplicate Payment' },
      { reason: 'duplicate_receipt' },
    ]);
  });
  it('processes each later provider delivery promptly regardless of earlier scan retries', async () => {
    const { attemptId } = await create();
    await service.handle((await scan.claim())[0]);
    await db.query(
      "UPDATE outbox SET recoveries=3,recover_at=now()+interval '1 hour' WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'",
      [attemptId],
    );
    for (let index = 0; index < 4; index++) {
      await service.receive(
        attemptId,
        `provider-tx-${index}`,
        'success',
        new Date(Date.now() + index),
      );
      await scan.run();
    }
    expect(
      await db.query(
        "SELECT recoveries FROM outbox WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'",
        [attemptId],
      ),
    ).toEqual([{ recoveries: 3 }]);
    expect(
      await db.query(
        'SELECT processed_at IS NOT NULL AS processed FROM receipts WHERE attempt_id=$1 ORDER BY receipt_sequence',
        [attemptId],
      ),
    ).toEqual(Array.from({ length: 5 }, () => ({ processed: true })));
    expect(
      await db.query(
        'SELECT reason FROM reconciliations WHERE attempt_id=$1 ORDER BY transaction_id',
        [attemptId],
      ),
    ).toEqual(
      Array.from({ length: 4 }, () => ({
        reason: 'Potential Duplicate Payment',
      })),
    );
  });
});

it('defaults both clients to DB 1 only in production and validates overrides', () => {
  try {
    vi.stubEnv('REDIS_DB', undefined);
    vi.stubEnv('NODE_ENV', 'development');
    expect(redisDatabase(new ConfigService())).toBe(0);
    vi.stubEnv('NODE_ENV', 'production');
    expect(redisDatabase(new ConfigService())).toBe(1);
    vi.stubEnv('REDIS_DB', '0');
    expect(redisDatabase(new ConfigService())).toBe(0);
    for (const value of ['', '-1', '1.1', 'abc', '9007199254740992']) {
      vi.stubEnv('REDIS_DB', value);
      expect(() => redisDatabase(new ConfigService())).toThrow('REDIS_DB');
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

integration('BullMQ replicas', () => {
  it('upserts one schedule, a second worker takes a different tick while the first is blocked', async () => {
    vi.stubEnv('REDIS_HOST', '127.0.0.1');
    vi.stubEnv('REDIS_PORT', '16389');
    vi.stubEnv('PAYMENT_SCAN_INTERVAL_MS', '150');
    vi.stubEnv('REDIS_DB', '1');
    const namespace = randomUUID();
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const starts = new Set<string>();
    const run = (name: string) => async () => {
      starts.add(name);
      await gate;
    };
    const a = await startScheduler(run('a'), namespace, new ConfigService(), settings().intervalMs);
    const b = await startScheduler(run('b'), namespace, new ConfigService(), settings().intervalMs);
    const sessions = new RedisService(new ConfigService({ REDIS_KEY_PREFIX: namespace }));
    const control = new Redis({ host: '127.0.0.1', port: 16389 });
    const sid = randomUUID();
    try {
      await expect.poll(() => starts.size, { timeout: 4000 }).toBe(2);
      expect(await a.queue.getJobSchedulers()).toHaveLength(1);
      await sessions.onModuleInit();
      await sessions.setSession(sid, 'fixture', Math.floor(Date.now() / 1000) + 60);
      const session = namespace + 'merchant-session:' + sid;
      const schedule = a.queue.toKey('repeat');
      expect(await control.exists(session, schedule)).toBe(0);
      await control.select(1);
      expect(await control.get(session)).toBe('fixture');
      expect(await control.zcard(schedule)).toBe(1);
      await sessions.deleteSession(sid);
      expect(await control.exists(session)).toBe(0);
      const active = await a.queue.getActive();
      expect(new Set(active.map((j) => j.id)).size).toBe(2);
    } finally {
      resume();
      control.disconnect();
      await sessions.onModuleDestroy();
      await a.queue.removeJobScheduler('scan');
      await Promise.all([a.worker.close(), b.worker.close()]);
      await a.queue.obliterate({ force: true });
      await Promise.all([a.queue.close(), b.queue.close()]);
      vi.unstubAllEnvs();
    }
  }, 12000);
});
