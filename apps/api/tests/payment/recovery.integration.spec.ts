// nexxo-fp: 04034dfc
import { randomBytes, randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { OutboxRepository } from '../../src/outbox/outbox.repository';
import { PaymentScan } from '../../src/outbox/payment-scan.service';
import { integration, testDb, testPayments } from '../testing';
import { MockProviderService } from '../../src/payment/provider/mock-provider.service';
import { PaymentService } from '../../src/payment/payment.service';

// Substitute database clock expressions at the query boundary. All locks,
// writes, rollbacks and concurrent transactions still run in PostgreSQL.
function controlledClock(db: DataSource, clock: { time: number }): DataSource {
  const sqlAtTime = (sql: string) =>
    sql.replace(
      /\b(?:clock_timestamp|now)\(\)/g,
      `'${new Date(clock.time).toISOString()}'::timestamptz`,
    );
  // Intercept the driver boundary for raw queries and repository-generated SQL alike.
  const createRunner = db.createQueryRunner.bind(db);
  vi.spyOn(db, 'createQueryRunner').mockImplementation((mode) => {
    const runner = createRunner(mode);
    const execute = runner.query.bind(runner);
    runner.query = (sql: string, parameters?: unknown[], structured?: boolean) =>
      structured ? execute(sqlAtTime(sql), parameters, true) : execute(sqlAtTime(sql), parameters);
    return runner;
  });
  return db;
}

const base = Date.parse('2030-01-01T00:00:00.000Z');

integration('Recovery and lease boundaries', () => {
  let db: DataSource;
  let service: PaymentService;
  let scan: PaymentScan;
  let provider: MockProviderService;
  const clock = { time: base };

  beforeAll(async () => {
    db = await testDb();
    await db.query(`
      CREATE TABLE test_fault (event text);
      INSERT INTO test_fault VALUES (NULL);
      CREATE FUNCTION reject_test_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.event = (SELECT event FROM test_fault LIMIT 1) THEN
          RAISE EXCEPTION 'Injected transaction failure';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER reject_test_event BEFORE INSERT ON audit_events
        FOR EACH ROW EXECUTE FUNCTION reject_test_event();
    `);
  });
  beforeEach(() => {
    clock.time = base;
    vi.stubEnv('OUTBOX_LEASE_MS', '15000');
    vi.stubEnv('OUTBOX_MAX_RETRIES', '3');
    vi.stubEnv('OUTBOX_BACKOFF_MS', '5000');
    vi.stubEnv('OUTBOX_BACKOFF_FACTOR', '2');
    vi.stubEnv('OUTBOX_RECOVERY_MS', '60000');
    vi.stubEnv('OUTBOX_MAX_RECOVERIES', '3');
    vi.stubEnv('MOCK_PROVIDER_DELAY_MS', '5000');
    vi.stubEnv('PAYMENT_TIMEOUT_MS', '30000');
    const timed = controlledClock(db, clock);
    provider = new MockProviderService(db);
    service = testPayments(timed, provider);
    scan = new PaymentScan(new OutboxRepository(timed), service);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await db.query('UPDATE test_fault SET event=NULL');
    await db.query('TRUNCATE merchants, request_keys, audit_events RESTART IDENTITY CASCADE');
  });
  afterAll(async () => {
    await db?.destroy();
  });

  async function create() {
    const token = randomBytes(32).toString('hex');
    const [{ id }] = await db.query(
      `WITH m AS (
         INSERT INTO merchants(email,display_name,password_hash) VALUES($1,'Demo','unused') RETURNING id
       ) INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at)
       SELECT id,$2,'Demo',125,'USD','unpaid',$3 FROM m RETURNING id`,
      [randomUUID() + '@example.test', token, new Date(base + 3600000)],
    );
    await service.charge(token, randomUUID(), { method: 'qr', outcome: 'success' });
    const [attempt] = await db.query('SELECT id FROM attempts WHERE invoice_id=$1', [id]);
    return { id: id as string, attemptId: attempt.id as string, token };
  }

  async function events(attemptId: string, event: string) {
    return db.query(
      'SELECT reason,details FROM audit_events WHERE attempt_id=$1 AND event=$2 ORDER BY id',
      [attemptId, event],
    );
  }
  async function state(attemptId: string) {
    return db.query(
      `SELECT a.status AS attempt,i.status AS invoice,o.kind,o.status,o.retries,o.recoveries,
              o.last_error,o.claim_id
         FROM attempts a JOIN invoices i ON i.id=a.invoice_id
         JOIN outbox o ON o.attempt_id=a.id WHERE a.id=$1 ORDER BY o.kind`,
      [attemptId],
    );
  }
  async function fault(event: string | null) {
    await db.query('UPDATE test_fault SET event=$1', [event]);
  }
  async function failBoth(attemptId: string, reverse: boolean) {
    const kinds = reverse
      ? ['PAYMENT_TIMEOUT', 'MOCK_PROVIDER_RESULT']
      : ['MOCK_PROVIDER_RESULT', 'PAYMENT_TIMEOUT'];
    for (const [index, kind] of kinds.entries()) {
      clock.time = base + (index === 0 ? 40000 : 70000);
      await db.query(
        `UPDATE outbox SET status='FAILED',failed_at=$3,recover_at=$4,
          retries=3,last_error='technical failure',claim_id=NULL,locked_until=NULL
          WHERE attempt_id=$1 AND kind=$2`,
        [attemptId, kind, new Date(clock.time), new Date(clock.time + 60000)],
      );
    }
  }

  it.each([-1, 0, 1])('checks ownership at lockedUntil %+d ms', async (offset) => {
    const a = await create();
    const b = await create();
    for (const item of [a, b]) {
      await db.query('UPDATE attempts SET timeout_at=$2 WHERE id=$1', [
        item.attemptId,
        new Date(base - 1),
      ]);
      await db.query(
        `UPDATE outbox SET due_at=CASE WHEN kind='PAYMENT_TIMEOUT' THEN $2::timestamptz ELSE $3::timestamptz END
         WHERE attempt_id=$1`,
        [item.attemptId, new Date(base - 1), new Date(base + 3600000)],
      );
    }
    const jobs = await scan.claim();
    expect(jobs).toHaveLength(2);
    const handle = jobs.find((j) => j.attempt_id === a.attemptId);
    const fail = jobs.find((j) => j.attempt_id === b.attemptId);
    if (!handle || !fail) throw new Error('Expected both timeout claims');
    clock.time = base + 15000 + offset;
    await service.handle(handle);
    await scan.fail(fail, 'test');

    if (offset < 0) {
      expect((await state(a.attemptId))[1]).toMatchObject({
        attempt: 'failed',
        invoice: 'unpaid',
        status: 'DONE',
      });
      expect(await events(a.attemptId, 'PAYMENT_FAILED')).toHaveLength(1);
      expect(await events(a.attemptId, 'OUTBOX_RECOVERED')).toHaveLength(0);
      expect((await state(b.attemptId))[1]).toMatchObject({ attempt: 'pending', status: 'RETRY' });
      expect(await events(b.attemptId, 'OUTBOX_RETRY_SCHEDULED')).toHaveLength(1);
    } else {
      expect((await state(a.attemptId))[1]).toMatchObject({
        attempt: 'pending',
        status: 'PROCESSING',
      });
      expect((await state(b.attemptId))[1]).toMatchObject({
        attempt: 'pending',
        status: 'PROCESSING',
      });
      expect(await events(a.attemptId, 'PAYMENT_FAILED')).toHaveLength(0);
      expect(await events(b.attemptId, 'OUTBOX_RETRY_SCHEDULED')).toHaveLength(0);
      const next = await scan.claim();
      expect(next).toHaveLength(2);
      for (const job of next) {
        const old = job.attempt_id === a.attemptId ? handle : fail;
        expect(job.retries).toBe(1);
        expect(job.claim_id).not.toBe(old.claim_id);
        await service.handle(old);
        await scan.fail(old, 'stale');
        await service.handle(job);
        await scan.fail(old, 'stale');
        expect(await events(job.attempt_id, 'PAYMENT_FAILED')).toHaveLength(1);
        expect(await events(job.attempt_id, 'OUTBOX_RETRY_SCHEDULED')).toHaveLength(0);
      }
    }
  });

  it('rolls back a takeover without consuming a retry and exhausts the final lease', async () => {
    const { attemptId } = await create();
    await db.query(
      `UPDATE outbox SET due_at=CASE WHEN kind='MOCK_PROVIDER_RESULT' THEN $2::timestamptz ELSE $3::timestamptz END
       WHERE attempt_id=$1`,
      [attemptId, new Date(base), new Date(base + 3600000)],
    );
    const [first] = await scan.claim();
    clock.time = base + 15000;
    await fault('OUTBOX_PROCESSING');
    await expect(scan.claim()).rejects.toThrow();
    expect((await state(attemptId))[0]).toMatchObject({
      status: 'PROCESSING',
      retries: 0,
      claim_id: first.claim_id,
    });
    await fault(null);
    const [second] = await scan.claim();
    expect(second.retries).toBe(1);
    await scan.fail(second, 'failure');
    clock.time = base + 24999;
    expect(await scan.claim()).toHaveLength(0);
    clock.time++;
    const [third] = await scan.claim();
    expect(third.retries).toBe(2);
    await scan.fail(third, 'failure');
    clock.time = base + 44999;
    expect(await scan.claim()).toHaveLength(0);
    clock.time++;
    const [fourth] = await scan.claim();
    expect(fourth.retries).toBe(3);
    clock.time = base + 60000;
    expect(await scan.claim()).toHaveLength(0);
    expect((await state(attemptId))[0]).toMatchObject({
      attempt: 'pending',
      status: 'FAILED',
      retries: 3,
    });
    expect(await events(attemptId, 'OUTBOX_FAILED')).toHaveLength(1);
  });

  it.each([false, true])(
    'ignores expired recovery failure and release after takeover=%s',
    async (takeover) => {
      const { attemptId } = await create();
      await service.receive(attemptId, 'recover-test', 'success', new Date(base + 1000));
      await failBoth(attemptId, false);
      clock.time = base + 130000;
      const repo = new OutboxRepository(db);
      const [job] = await repo.claimRecoveries();
      expect(job).toBeDefined();
      clock.time += 60000;
      if (takeover) expect((await repo.claimRecoveries())[0].claim_id).not.toBe(job.claim_id);
      const before = await state(attemptId);
      await repo.failRecovery(job, 'stale failure');
      await repo.releaseRecovery(job);
      expect(await state(attemptId)).toEqual(before);
      expect(await events(attemptId, 'OUTBOX_RECOVERY_FAILED')).toHaveLength(0);
    },
  );

  it.each([0, 3])(
    'rejects an expired claim after waiting for a lock at retry %i',
    async (retries) => {
      clock.time = base;
      const { attemptId } = await create();
      clock.time = base + 5000;
      await db.query('UPDATE outbox SET retries=$1 WHERE attempt_id=$2', [retries, attemptId]);
      const [job] = await scan.claim();
      if (!job) throw new Error('Expected claimed job');
      await db.query('UPDATE outbox SET locked_until=$2 WHERE id=$1', [
        job.id,
        new Date(base + 6000),
      ]);
      const holder = db.createQueryRunner();
      await holder.connect();
      await holder.startTransaction();
      await holder.query('SELECT id FROM outbox WHERE id=$1 FOR UPDATE', [job.id]);
      try {
        const [{ pid }] = await holder.query('SELECT pg_backend_pid() AS pid');
        const failing = scan.fail(job, 'expired during lock wait');
        await expect
          .poll(
            async () =>
              (
                await db.query(
                  `SELECT count(*)::int n FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))`,
                  [pid],
                )
              )[0].n,
          )
          .toBeGreaterThan(0);
        clock.time = base + 6001;
        await holder.commitTransaction();
        await failing;
      } finally {
        if (holder.isTransactionActive) await holder.rollbackTransaction();
        await holder.release();
      }
      const [{ status, claim_id: claimId }] = await db.query(
        'SELECT status,claim_id FROM outbox WHERE id=$1',
        [job.id],
      );
      expect(status).toBe('PROCESSING');
      expect(await events(attemptId, 'OUTBOX_FAILED')).toHaveLength(0);
      expect(claimId).toBe(job.claim_id);
      expect(await events(attemptId, 'OUTBOX_RETRY_SCHEDULED')).toHaveLength(0);
    },
  );

  it.each([
    ['api', false],
    ['sweep', false],
    ['race', false],
    ['api', true],
    ['sweep', true],
    ['race', true],
  ] as const)('recovers a failed timeout once via %s, link expired=%s', async (source, expired) => {
    const { id, attemptId } = await create();
    clock.time = base + 30000;
    if (expired)
      await db.query('UPDATE invoices SET expires_at=$2 WHERE id=$1', [id, new Date(base + 10000)]);
    await db.query(
      `UPDATE outbox SET status='FAILED',failed_at=$2,retries=3,last_error='timeout failure'
       WHERE attempt_id=$1 AND kind='PAYMENT_TIMEOUT'`,
      [attemptId, new Date(clock.time)],
    );
    await db.query(
      `UPDATE outbox SET due_at=$2 WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'`,
      [attemptId, new Date(base + 3600000)],
    );
    await fault('OUTBOX_RECOVERED');
    await expect(service.refresh(id, 'api')).rejects.toThrow();
    expect((await state(attemptId))[1]).toMatchObject({
      attempt: 'pending',
      invoice: 'pending',
      status: 'FAILED',
      last_error: 'timeout failure',
    });
    expect(await events(attemptId, 'PAYMENT_FAILED')).toHaveLength(0);
    expect(await events(attemptId, 'OUTBOX_RECOVERED')).toHaveLength(0);
    await fault(null);
    if (source === 'race') {
      await Promise.all([service.refresh(id, 'api'), service.refresh(id, 'sweep'), scan.run()]);
    } else {
      await service.refresh(id, source);
    }
    await Promise.all([service.refresh(id), scan.run()]);
    const rows = await state(attemptId);
    expect(rows[0]).toMatchObject({
      attempt: 'failed',
      invoice: expired ? 'expired' : 'unpaid',
      status: 'PENDING',
    });
    expect(rows[1]).toMatchObject({
      status: 'RECOVERED',
      retries: 3,
      last_error: 'timeout failure',
    });
    const recovered = await events(attemptId, 'OUTBOX_RECOVERED');
    expect(recovered).toHaveLength(1);
    expect(recovered[0]).toMatchObject({
      reason: 'timeout_recovered',
      details: {
        kind: 'PAYMENT_TIMEOUT',
        before: 'FAILED',
        after: 'RECOVERED',
        recoveredAt: new Date(clock.time).toISOString(),
        retries: 3,
        lastError: 'timeout failure',
      },
    });
    expect(['api', 'worker']).toContain(recovered[0].details.source);
    if (source !== 'race')
      expect(recovered[0].details.source).toBe(source === 'api' ? 'api' : 'worker');
    expect(await events(attemptId, 'PAYMENT_FAILED')).toHaveLength(1);
  });

  it.each([
    [false, 130],
    [true, 130],
    [false, 190],
    [true, 190],
    [false, 0],
    [true, 0],
  ] as const)(
    'uses the later failure for recovery, reverse=%s successAt=%s',
    async (reverse, successAt) => {
      const { id, attemptId } = await create();
      clock.time = base + 5000;
      await provider.prepareCharge(attemptId, 'success');
      await service.receive(attemptId, 'mock-' + attemptId, 'success', new Date(clock.time));
      await failBoth(attemptId, reverse);
      const recover = vi.spyOn(service, 'recover');

      for (const second of [100, 125, 130, 190, 250, 255]) {
        clock.time = base + second * 1000;
        await fault(successAt && second >= successAt ? null : 'PROVIDER_RECEIPT');
        await Promise.all([scan.run(), scan.run()]);
        const expected = second < 130 ? 0 : Math.min(3, 1 + Math.floor((second - 130) / 60));
        const success = successAt !== 0 && second >= successAt;
        const count = success ? Math.min(expected, successAt === 130 ? 1 : 2) : expected;
        expect(recover).toHaveBeenCalledTimes(count);
        const rows = await state(attemptId);
        if (success) {
          expect(rows[0]).toMatchObject({
            attempt: 'succeeded',
            invoice: 'paid',
            status: 'RECOVERED',
            recoveries: count,
          });
          expect(rows[1]).toMatchObject({ status: 'SKIPPED' });
          expect(await events(attemptId, 'PAYMENT_SUCCEEDED')).toHaveLength(1);
          expect(await events(attemptId, 'OUTBOX_RECOVERED')).toHaveLength(1);
          expect(await events(attemptId, 'PROVIDER_RECEIPT')).toHaveLength(1);
        } else {
          expect(rows[0]).toMatchObject({
            attempt: 'pending',
            invoice: 'pending',
            status: 'FAILED',
            recoveries: count,
          });
          expect(rows[1]).toMatchObject({ status: 'FAILED' });
          expect(await events(attemptId, 'PAYMENT_SUCCEEDED')).toHaveLength(0);
          expect(await events(attemptId, 'OUTBOX_RECOVERED')).toHaveLength(0);
          expect(await events(attemptId, 'PROVIDER_RECEIPT')).toHaveLength(0);
          expect(
            await db.query('SELECT processed_at FROM receipts WHERE attempt_id=$1', [attemptId]),
          ).toEqual([{ processed_at: null }]);
          if (count === 3) {
            await Promise.all([service.refresh(id), service.refresh(id, 'sweep'), scan.run()]);
            expect(recover).toHaveBeenCalledTimes(3);
            expect((await state(attemptId))[0]).toMatchObject({
              attempt: 'pending',
              invoice: 'pending',
              status: 'FAILED',
              recoveries: 3,
            });
          }
        }
      }
      expect(
        await db.query('SELECT 1 FROM reconciliations WHERE attempt_id=$1', [attemptId]),
      ).toHaveLength(0);
      expect(
        await db.query('SELECT 1 FROM mock_charges WHERE attempt_id=$1', [attemptId]),
      ).toHaveLength(1);
    },
  );

  it('allows API settlement before exhaustion and prevents a concurrent recovery from duplicating it', async () => {
    const { id, attemptId } = await create();
    await service.receive(attemptId, 'saved', 'success', new Date(base + 5000));
    await failBoth(attemptId, false);
    clock.time = base + 130000;
    await Promise.all([service.refresh(id), scan.recoverDue(), scan.recoverDue()]);
    expect((await state(attemptId))[0]).toMatchObject({
      attempt: 'succeeded',
      invoice: 'paid',
      status: 'RECOVERED',
    });
    expect(await events(attemptId, 'PAYMENT_SUCCEEDED')).toHaveLength(1);
    expect(await events(attemptId, 'OUTBOX_RECOVERED')).toHaveLength(1);
    expect(await events(attemptId, 'PROVIDER_RECEIPT')).toHaveLength(1);
  });

  it.each([true, false])(
    'reconciles a late success for an older attempt with concurrent retries, succeeds=%s',
    async (ok) => {
      const a = await create();
      clock.time = base + 30000;
      await service.refresh(a.id);
      await service.charge(a.token, randomUUID(), { method: 'bank', outcome: 'success' });
      const [{ id: b }] = await db.query(
        "SELECT id FROM attempts WHERE invoice_id=$1 AND status='pending'",
        [a.id],
      );
      await service.receive(b, 'b', 'success', new Date(base + 31000));
      await service.refresh(a.id);
      await service.receive(a.attemptId, 'late-a', 'success', new Date(base + 35000));
      clock.time = base + 40000;
      await db.query(
        `UPDATE outbox SET status='FAILED',failed_at=$2,recover_at=$3,retries=3,last_error='technical failure'
       WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'`,
        [a.attemptId, new Date(clock.time), new Date(base + 100000)],
      );
      await fault('PROVIDER_RECEIPT');
      const recover = vi.spyOn(service, 'recover');
      for (const second of [99, 100, 160, 220, 225]) {
        clock.time = base + second * 1000;
        if (ok && second === 160) await fault(null);
        await Promise.all([scan.recoverDue(), scan.recoverDue()]);
        const count = second < 100 ? 0 : Math.min(3, 1 + Math.floor((second - 100) / 60));
        expect(recover).toHaveBeenCalledTimes(ok && second >= 160 ? 2 : count);
        expect(
          await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [a.attemptId]),
        ).toEqual(ok && second >= 160 ? [{ reason: 'Late Success' }] : []);
        expect((await state(a.attemptId))[0]).toMatchObject({
          attempt: 'failed',
          invoice: 'paid',
          status: ok && second >= 160 ? 'RECOVERED' : 'FAILED',
        });
        expect((await state(b))[0]).toMatchObject({ attempt: 'succeeded', invoice: 'paid' });
      }
      expect(await events(a.attemptId, 'OUTBOX_RECOVERED')).toHaveLength(ok ? 1 : 0);
      expect(
        await db.query(
          'SELECT processed_at IS NOT NULL AS processed FROM receipts WHERE attempt_id=$1',
          [a.attemptId],
        ),
      ).toEqual([{ processed: ok }]);
    },
  );
});
