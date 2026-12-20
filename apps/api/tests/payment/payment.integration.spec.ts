// nexxo-fp: e7701bd1
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lock } from '../../src/persistence/transaction-lock';
import { settings } from '../../src/config/payment-settings';
import { integration, testDb, testPayments } from '../testing';
import { MockProviderService } from '../../src/payment/provider/mock-provider.service';
import { PaymentService } from '../../src/payment/payment.service';
import type { PaymentJob, PaymentMethod, PaymentOutcome } from '../../src/payment/payment.types';

integration('Payment flow against PostgreSQL', () => {
  let db: DataSource;
  let payments: PaymentService;
  let provider: MockProviderService;

  beforeAll(async () => {
    db = await testDb();
    provider = new MockProviderService(db);
    payments = testPayments(db, provider);
  }, 60000);

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  }, 60000);

  async function invoice(currency = 'VND', ttlMs = 600000) {
    const merchantId = randomUUID();
    const token = randomBytes(32).toString('hex');
    await db.query(
      'INSERT INTO merchants (id, email, display_name, password_hash) VALUES ($1, $2, $3, $4)',
      [merchantId, merchantId + '@example.test', 'Test merchant', 'unused'],
    );
    const [row] = await db.query(
      `INSERT INTO invoices (merchant_id, token, description, amount, currency, status, expires_at)
       VALUES ($1, $2, 'Test invoice', 123450, $3, 'unpaid',
         clock_timestamp() + $4 * interval '1 millisecond') RETURNING id`,
      [merchantId, token, currency, ttlMs],
    );
    return { id: row.id as string, token };
  }

  async function start(
    token: string,
    method: PaymentMethod = 'card',
    outcome: PaymentOutcome = 'success',
  ) {
    const key = randomUUID();
    const view = await payments.charge(token, key, { method, outcome });
    const [attempt] = await db.query(
      'SELECT id,created_at,due_at,timeout_at FROM attempts WHERE reference = $1',
      [view.reference],
    );
    return { key, view, attempt };
  }

  async function count(sql: string, args: unknown[] = []): Promise<number> {
    const [row] = await db.query(sql, args);
    return Number(row.count);
  }

  async function claim(attemptId: string, kind: PaymentJob['kind'] = 'MOCK_PROVIDER_RESULT') {
    const claimId = randomUUID();
    const [row] = await db.query(
      `WITH updated AS (
        UPDATE outbox SET status='PROCESSING', claim_id=$3,
          locked_until=clock_timestamp() + interval '30 seconds'
        WHERE attempt_id=$1 AND kind=$2 RETURNING id, attempt_id, kind, claim_id
       ) SELECT id,attempt_id,kind,claim_id FROM updated`,
      [attemptId, kind, claimId],
    );
    return row as PaymentJob;
  }

  async function states(attemptId: string) {
    const [row] = await db.query(
      `SELECT a.status AS attempt, i.status AS invoice
       FROM attempts a JOIN invoices i ON i.id=a.invoice_id WHERE a.id=$1`,
      [attemptId],
    );
    return row;
  }

  async function outbox(attemptId: string) {
    return db.query('SELECT kind, status FROM outbox WHERE attempt_id=$1 ORDER BY kind', [
      attemptId,
    ]);
  }

  async function waitForKey(key: string) {
    const hash = createHash('sha256')
      .update(JSON.stringify(['payment', key]))
      .digest('hex');
    for (let i = 0; i < 200; i++) {
      const [row] = await db.query(
        'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS available',
        ['key:' + hash],
      );
      if (!row.available) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Request did not acquire the key lock');
  }

  async function waitUntilExpiry(invoiceId: string) {
    await db.query(
      `SELECT pg_sleep(GREATEST(0, EXTRACT(EPOCH FROM (expires_at - clock_timestamp()))) + 0.03)
       FROM invoices WHERE id=$1`,
      [invoiceId],
    );
  }

  describe.each(['card', 'bank', 'qr', 'wallet'] as const)('%s', (method) => {
    it.each([
      ['VND', 'success'],
      ['VND', 'fail'],
      ['USD', 'success'],
      ['USD', 'fail'],
    ] as const)('settles %s / %s once', async (currency, outcome) => {
      const inv = await invoice(currency);
      const { view, attempt, key } = await start(inv.token, method, outcome);
      expect(view.status).toBe('pending');
      expect(view.invoice).toMatchObject({ amount: '123450', currency, status: 'pending' });
      expect(await outbox(attempt.id)).toEqual([
        { kind: 'MOCK_PROVIDER_RESULT', status: 'PENDING' },
        { kind: 'PAYMENT_TIMEOUT', status: 'PENDING' },
      ]);
      const job = await claim(attempt.id);
      await payments.handle(job);
      await payments.handle(job);
      const result = await payments.readAttempt(inv.token, view.reference);
      expect(result.status).toBe(outcome === 'success' ? 'succeeded' : 'failed');
      expect(result.invoice.status).toBe(outcome === 'success' ? 'paid' : 'unpaid');
      expect(await payments.charge(inv.token, key, { method, outcome })).toEqual(result);
      expect(
        await count('SELECT count(*) FROM mock_charges WHERE attempt_id=$1', [attempt.id]),
      ).toBe(1);
      expect(await count('SELECT count(*) FROM receipts WHERE attempt_id=$1', [attempt.id])).toBe(
        1,
      );
      expect(
        await count(
          "SELECT count(*) FROM audit_events WHERE attempt_id=$1 AND event IN ('PAYMENT_SUCCEEDED','PAYMENT_FAILED')",
          [attempt.id],
        ),
      ).toBe(1);
      expect(await outbox(attempt.id)).toEqual([
        { kind: 'MOCK_PROVIDER_RESULT', status: 'DONE' },
        { kind: 'PAYMENT_TIMEOUT', status: 'SKIPPED' },
      ]);
    });
  });

  it('replays the original attempt even after a later payment succeeds', async () => {
    const inv = await invoice();
    const a = await start(inv.token, 'card', 'fail');
    await payments.handle(await claim(a.attempt.id));
    const b = await start(inv.token, 'bank', 'success');
    const pending = await payments.charge(inv.token, a.key, { method: 'card', outcome: 'fail' });
    expect(pending).toMatchObject({
      reference: a.view.reference,
      status: 'failed',
      invoice: { status: 'pending' },
    });
    await payments.handle(await claim(b.attempt.id));
    const paid = await payments.charge(inv.token, a.key, { method: 'card', outcome: 'fail' });
    expect(paid).toMatchObject({
      reference: a.view.reference,
      status: 'failed',
      invoice: { status: 'paid' },
    });
    expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [inv.id])).toBe(2);
    expect(
      await count(
        "SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='PAYMENT_SUCCEEDED'",
        [inv.id],
      ),
    ).toBe(1);
  });

  it('rejects missing, conflicting and cross-invoice keys without creating extra work', async () => {
    const a = await invoice();
    const b = await invoice();
    await expect(
      payments.charge(a.token, undefined, { method: 'card', outcome: 'success' }),
    ).rejects.toThrow();
    expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [a.id])).toBe(0);
    const first = await start(a.token);
    await expect(
      payments.charge(a.token, first.key, { method: 'bank', outcome: 'success' }),
    ).rejects.toThrow();
    await expect(
      payments.charge(a.token, first.key, { method: 'card', outcome: 'fail' }),
    ).rejects.toThrow();
    await expect(
      payments.charge(b.token, first.key, { method: 'card', outcome: 'success' }),
    ).rejects.toThrow();
    await expect(payments.readAttempt(b.token, first.view.reference)).rejects.toThrow();
    const blockedKey = randomUUID();
    await expect(
      payments.charge(a.token, blockedKey, { method: 'qr', outcome: 'fail' }),
    ).rejects.toThrow();
    await payments.handle(await claim(first.attempt.id));
    await expect(
      payments.charge(a.token, blockedKey, { method: 'qr', outcome: 'fail' }),
    ).rejects.toThrow();
    expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [b.id])).toBe(0);
    expect(
      await count(
        "SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='PAYMENT_REJECTED'",
        [a.id],
      ),
    ).toBe(5);
    expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [a.id])).toBe(1);
  });

  it('persists provider idempotency across a crash before receipt storage', async () => {
    const inv = await invoice();
    const a = await start(inv.token);
    await provider.prepareCharge(a.attempt.id, 'success');
    const original = await provider.result(db.manager, a.attempt.id);
    await provider.prepareCharge(a.attempt.id, 'fail');
    const repeated = await provider.result(db.manager, a.attempt.id);
    expect(repeated).toEqual(original);
    await payments.handle(await claim(a.attempt.id));
    expect(
      await count('SELECT count(*) FROM mock_charges WHERE attempt_id=$1', [a.attempt.id]),
    ).toBe(1);
    expect(await count('SELECT count(*) FROM receipts WHERE attempt_id=$1', [a.attempt.id])).toBe(
      1,
    );
    expect(await states(a.attempt.id)).toEqual({ attempt: 'succeeded', invoice: 'paid' });
  });

  it('refresh applies a saved receipt without calling the provider again', async () => {
    const inv = await invoice();
    const a = await start(inv.token);
    const job = await claim(a.attempt.id);
    await payments.receive(a.attempt.id, 'saved-transaction', 'success', a.attempt.created_at);
    const view = await payments.readAttempt(inv.token, a.view.reference);
    expect(view).toMatchObject({ status: 'succeeded', invoice: { status: 'paid' } });
    await payments.handle(job);
    expect(
      await count('SELECT count(*) FROM mock_charges WHERE attempt_id=$1', [a.attempt.id]),
    ).toBe(0);
    expect(await count('SELECT count(*) FROM receipts WHERE attempt_id=$1', [a.attempt.id])).toBe(
      1,
    );
  });

  it.each([true, false])('settles failure with link expired = %s', async (expired) => {
    const inv = await invoice();
    const a = await start(inv.token, 'wallet', 'fail');
    if (expired)
      await db.query(
        "UPDATE invoices SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        [inv.id],
      );
    await payments.handle(await claim(a.attempt.id));
    expect(await states(a.attempt.id)).toEqual({
      attempt: 'failed',
      invoice: expired ? 'expired' : 'unpaid',
    });
  });

  it.each([25000, 29999, 30000, 30001])(
    'uses receipt time at %i ms after attempt creation',
    async (elapsed) => {
      const inv = await invoice();
      const a = await start(inv.token);
      const receivedAt = new Date(a.attempt.created_at.getTime() + elapsed);
      await payments.receive(a.attempt.id, 'boundary', 'success', receivedAt);
      await payments.refresh(inv.id);
      const timely = elapsed < 30000;
      expect(await states(a.attempt.id)).toEqual({
        attempt: timely ? 'succeeded' : 'failed',
        invoice: timely ? 'paid' : 'unpaid',
      });
      expect(
        await count('SELECT count(*) FROM reconciliations WHERE attempt_id=$1', [a.attempt.id]),
      ).toBe(timely ? 0 : 1);
    },
  );

  it('waits for receipt transactions and respects commit or rollback before timeout', async () => {
    for (const commit of [true, false]) {
      const inv = await invoice();
      const a = await start(inv.token);
      await db.query(
        "UPDATE attempts SET timeout_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        [a.attempt.id],
      );
      const runner = db.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await lock(runner.manager, 'receipt:' + a.attempt.id);
        await runner.query(
          `INSERT INTO receipts (attempt_id,transaction_id,outcome,received_at)
           SELECT id,'uncommitted','success',timeout_at-interval '1 millisecond' FROM attempts WHERE id=$1`,
          [a.attempt.id],
        );
        let completed = false;
        const refresh = payments.refresh(inv.id).then(() => {
          completed = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(completed).toBe(false);
        if (commit) await runner.commitTransaction();
        else await runner.rollbackTransaction();
        await refresh;
        expect(await states(a.attempt.id)).toEqual({
          attempt: commit ? 'succeeded' : 'failed',
          invoice: commit ? 'paid' : 'unpaid',
        });
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
      }
    }
  });

  it('classifies late, repeated and distinct successes without changing a later attempt', async () => {
    const inv = await invoice();
    const a = await start(inv.token, 'card', 'fail');
    await payments.handle(await claim(a.attempt.id));
    const b = await start(inv.token, 'bank', 'success');
    await payments.handle(await claim(b.attempt.id));
    const when = new Date(a.attempt.created_at.getTime() + 1000);
    await payments.receive(a.attempt.id, 'late-a', 'success', when);
    await payments.receive(a.attempt.id, 'late-a', 'success', when);
    await payments.receive(a.attempt.id, 'late-a', 'fail', when);
    await payments.recover(a.attempt.id);
    expect(await states(a.attempt.id)).toEqual({ attempt: 'failed', invoice: 'paid' });
    expect(await states(b.attempt.id)).toEqual({ attempt: 'succeeded', invoice: 'paid' });
    expect(
      await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [a.attempt.id]),
    ).toEqual([{ reason: 'Late Success' }]);
    expect(
      await count(
        "SELECT count(*) FROM audit_events WHERE attempt_id=$1 AND event='PROVIDER_RECEIPT'",
        [a.attempt.id],
      ),
    ).toBe(4);
    await payments.recover(a.attempt.id);
    expect(
      await count(
        "SELECT count(*) FROM audit_events WHERE attempt_id=$1 AND event='PROVIDER_RECEIPT'",
        [a.attempt.id],
      ),
    ).toBe(4);
    await payments.receive(
      b.attempt.id,
      'other-success',
      'success',
      new Date(b.attempt.created_at.getTime() + 1000),
    );
    await payments.recover(b.attempt.id);
    expect(
      await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [b.attempt.id]),
    ).toEqual([{ reason: 'Potential Duplicate Payment' }]);
  });

  it.each([
    ['fail', 'success', false, 'failed', 'Late Success'],
    ['success', 'fail', false, 'succeeded', null],
    ['fail', 'success', true, 'failed', 'Late Success'],
    ['success', 'fail', true, 'succeeded', null],
  ] as const)(
    'orders %s then %s with equal timestamps = %s',
    async (first, second, equal, status, reason) => {
      const inv = await invoice();
      const a = await start(inv.token);
      const base = a.attempt.created_at.getTime();
      // Store in reverse order when timestamps differ to exercise received_at precedence.
      if (equal) {
        await payments.receive(a.attempt.id, 'x', first, new Date(base + 1000));
        await payments.receive(a.attempt.id, 'x', second, new Date(base + 1000));
      } else {
        await payments.receive(a.attempt.id, 'x', second, new Date(base + 1001));
        await payments.receive(a.attempt.id, 'x', first, new Date(base + 1000));
      }
      await payments.refresh(inv.id);
      expect(await states(a.attempt.id)).toEqual({
        attempt: status,
        invoice: status === 'succeeded' ? 'paid' : 'unpaid',
      });
      const items = await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [
        a.attempt.id,
      ]);
      expect(items).toEqual(reason ? [{ reason }] : []);
    },
  );

  it('keeps exhausted recovery pending until a scheduled recovery applies the receipt', async () => {
    const inv = await invoice();
    const a = await start(inv.token);
    await payments.receive(a.attempt.id, 'saved', 'success', a.attempt.created_at);
    await db.query(
      `UPDATE outbox SET status='FAILED', failed_at=clock_timestamp(), recoveries=3
       WHERE attempt_id=$1`,
      [a.attempt.id],
    );
    await payments.refresh(inv.id);
    await payments.refresh(inv.id, 'sweep');
    expect(await states(a.attempt.id)).toEqual({ attempt: 'pending', invoice: 'pending' });
    await payments.recover(a.attempt.id);
    expect(await states(a.attempt.id)).toEqual({ attempt: 'succeeded', invoice: 'paid' });
    expect(await outbox(a.attempt.id)).toEqual([
      { kind: 'MOCK_PROVIDER_RESULT', status: 'RECOVERED' },
      { kind: 'PAYMENT_TIMEOUT', status: 'SKIPPED' },
    ]);
  });

  it('admits a request before expiry even when it commits after expiry and a replay waits', async () => {
    const inv = await invoice('VND', 1500);
    const key = randomUUID();
    const runner = db.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [inv.id]);
      const original = payments.charge(inv.token, key, { method: 'card', outcome: 'success' });
      await waitForKey(key);
      await waitUntilExpiry(inv.id);
      const replay = payments.charge(inv.token, key, { method: 'card', outcome: 'success' });
      const sweep = payments.refresh(inv.id, 'sweep');
      await runner.commitTransaction();
      const [one, two] = await Promise.all([original, replay, sweep]).then(([a, b]) => [a, b]);
      expect(two.reference).toBe(one.reference);
      expect(one.status).toBe('pending');
      expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [inv.id])).toBe(1);
      expect(
        await count(
          'SELECT count(*) FROM outbox WHERE attempt_id=(SELECT id FROM attempts WHERE invoice_id=$1)',
          [inv.id],
        ),
      ).toBe(2);
      expect(
        await count(
          "SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='INVOICE_EXPIRED'",
          [inv.id],
        ),
      ).toBe(0);
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  }, 15000);

  it('rejects a replay after expiry when the original transaction rolls back', async () => {
    const inv = await invoice('VND', 1500);
    const key = randomUUID();
    await db.query(`CREATE FUNCTION reject_test_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Test rollback'; END $$;
      CREATE TRIGGER reject_test_attempt BEFORE INSERT ON attempts
      FOR EACH ROW EXECUTE FUNCTION reject_test_attempt()`);
    const runner = db.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [inv.id]);
      const original = payments.charge(inv.token, key, { method: 'card', outcome: 'success' }).then(
        () => true,
        () => false,
      );
      await waitForKey(key);
      await waitUntilExpiry(inv.id);
      const replay = payments.charge(inv.token, key, { method: 'card', outcome: 'success' }).then(
        () => true,
        () => false,
      );
      const sweep = payments.refresh(inv.id, 'sweep');
      await runner.commitTransaction();
      expect(await original).toBe(false);
      expect(await replay).toBe(false);
      await sweep;
      expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [inv.id])).toBe(0);
      expect(
        await count(
          "SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='INVOICE_EXPIRED'",
          [inv.id],
        ),
      ).toBe(1);
      expect(
        await count(
          "SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='PAYMENT_REJECTED' AND reason='expired'",
          [inv.id],
        ),
      ).toBe(1);
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
      await db.query(
        'DROP TRIGGER reject_test_attempt ON attempts; DROP FUNCTION reject_test_attempt()',
      );
    }
  }, 15000);
  it.each([
    ['success', 'none'],
    ['fail', 'none'],
    ['success', 'pending'],
    ['fail', 'pending'],
    ['success', 'paid'],
    ['fail', 'paid'],
  ] as const)(
    'keeps later attempts unchanged after a late %s with B %s',
    async (outcome, later) => {
      const inv = await invoice();
      const a = await start(inv.token);
      await db.query(
        `UPDATE attempts SET created_at=clock_timestamp()-interval '31 seconds',
        timeout_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
        [a.attempt.id],
      );
      await payments.refresh(inv.id);
      expect(await states(a.attempt.id)).toEqual({ attempt: 'failed', invoice: 'unpaid' });
      const b = later === 'none' ? undefined : await start(inv.token, 'bank', 'success');
      if (b && later === 'paid') await payments.handle(await claim(b.attempt.id));
      const snapshot = async () =>
        b
          ? {
              attempt: await db.query(
                'SELECT id,invoice_id,reference,method,outcome,status,created_at,due_at,timeout_at,transaction_id,finished_at FROM attempts WHERE id=$1',
                [b.attempt.id],
              ),
              outbox: await db.query(
                'SELECT id,attempt_id,kind,status,due_at,claim_id,locked_until,retries,last_error,failed_at,recoveries,recover_at FROM outbox WHERE attempt_id=$1 ORDER BY id',
                [b.attempt.id],
              ),
            }
          : undefined;
      const before = await snapshot();
      const [time] = await db.query('SELECT clock_timestamp() AS now');
      await payments.receive(a.attempt.id, 'late-transaction', outcome, time.now);
      await payments.handle(await claim(a.attempt.id));
      expect(await states(a.attempt.id)).toEqual({
        attempt: 'failed',
        invoice: later === 'none' ? 'unpaid' : later,
      });
      expect(await snapshot()).toEqual(before);
      expect(
        await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [a.attempt.id]),
      ).toEqual(outcome === 'success' ? [{ reason: 'Late Success' }] : []);
      expect(
        await count(
          "SELECT count(*) FROM audit_events WHERE attempt_id=$1 AND event='PROVIDER_RECEIPT'",
          [a.attempt.id],
        ),
      ).toBe(1);
    },
  );

  it('admits only one of two simultaneous new keys and remembers the rejection', async () => {
    const inv = await invoice();
    const keys = [randomUUID(), randomUUID()];
    const command = { method: 'card', outcome: 'fail' } as const;
    const results = await Promise.allSettled(
      keys.map((key) => payments.charge(inv.token, key, command)),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.findIndex((result) => result.status === 'rejected');
    const accepted = results.find((result) => result.status === 'fulfilled');
    if (!accepted || accepted.status !== 'fulfilled') throw new Error('Missing accepted attempt');
    const [attempt] = await db.query('SELECT id FROM attempts WHERE reference=$1', [
      accepted.value.reference,
    ]);
    await payments.handle(await claim(attempt.id));
    await expect(payments.charge(inv.token, keys[rejected], command)).rejects.toThrow();
    expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [inv.id])).toBe(1);
  });

  it('rejects a new key received while A was pending even if A finishes before B gets the lock', async () => {
    const inv = await invoice();
    const a = await start(inv.token, 'card', 'fail');
    await payments.receive(a.attempt.id, 'failure', 'fail', a.attempt.created_at);
    const runner = db.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [inv.id]);
      const finishing = payments.refresh(inv.id);
      let locked = false;
      for (let i = 0; i < 200 && !locked; i++) {
        const [row] = await db.query(
          'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS available',
          ['intake:' + inv.id],
        );
        locked = !row.available;
        if (!locked) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(locked).toBe(true);
      const key = randomUUID();
      const b = payments.charge(inv.token, key, { method: 'bank', outcome: 'success' }).then(
        () => true,
        () => false,
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      await runner.commitTransaction();
      await finishing;
      expect(await b).toBe(false);
      await expect(
        payments.charge(inv.token, key, { method: 'bank', outcome: 'success' }),
      ).rejects.toThrow();
      expect(await states(a.attempt.id)).toEqual({ attempt: 'failed', invoice: 'unpaid' });
      expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [inv.id])).toBe(1);
      const fresh = await start(inv.token, 'bank', 'success');
      expect(fresh.view.status).toBe('pending');
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  }, 15000);

  it('accepts timely success after link expiry and expires on timeout after link expiry', async () => {
    for (const timeout of [false, true]) {
      const inv = await invoice();
      const a = await start(inv.token);
      await db.query(
        "UPDATE invoices SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        [inv.id],
      );
      if (timeout) {
        await db.query(
          "UPDATE attempts SET timeout_at=clock_timestamp()-interval '1 second' WHERE id=$1",
          [a.attempt.id],
        );
        await payments.refresh(inv.id, 'sweep');
      } else {
        await payments.handle(await claim(a.attempt.id));
      }
      expect(await states(a.attempt.id)).toEqual({
        attempt: timeout ? 'failed' : 'succeeded',
        invoice: timeout ? 'expired' : 'paid',
      });
      await expect(
        payments.charge(inv.token, randomUUID(), { method: 'card', outcome: 'success' }),
      ).rejects.toThrow();
    }
  });

  it('preserves the original link and attempt deadlines across configuration changes', async () => {
    const names = ['PAYMENT_LINK_TTL_MS', 'MOCK_PROVIDER_DELAY_MS', 'PAYMENT_TIMEOUT_MS'] as const;
    const original = names.map((name) => process.env[name]);
    try {
      process.env.PAYMENT_LINK_TTL_MS = '600000';
      process.env.MOCK_PROVIDER_DELAY_MS = '5000';
      process.env.PAYMENT_TIMEOUT_MS = '30000';
      const inv = await invoice('USD', settings().linkTtlMs);
      const a = await start(inv.token, 'card', 'fail');
      const oldExpiry = a.view.invoice.expiresAt;
      process.env.PAYMENT_LINK_TTL_MS = '1800000';
      process.env.MOCK_PROVIDER_DELAY_MS = '8000';
      process.env.PAYMENT_TIMEOUT_MS = '45000';
      // Recreate providers to simulate deployment with a new configuration.
      payments = testPayments(db, provider);
      expect(a.attempt.due_at.getTime() - a.attempt.created_at.getTime()).toBe(5000);
      expect(a.attempt.timeout_at.getTime() - a.attempt.created_at.getTime()).toBe(30000);
      await payments.handle(await claim(a.attempt.id));
      const b = await start(inv.token, 'wallet', 'success');
      expect(b.view.invoice.expiresAt).toBe(oldExpiry);
      expect(b.attempt.due_at.getTime() - b.attempt.created_at.getTime()).toBe(8000);
      expect(b.attempt.timeout_at.getTime() - b.attempt.created_at.getTime()).toBe(45000);
      const next = await invoice('USD', settings().linkTtlMs);
      const [row] = await db.query(
        'SELECT EXTRACT(EPOCH FROM (expires_at-created_at))*1000 AS ttl FROM invoices WHERE id=$1',
        [next.id],
      );
      expect(Math.abs(Number(row.ttl) - 1800000)).toBeLessThan(1000);
    } finally {
      names.forEach((name, index) => {
        if (original[index] === undefined) delete process.env[name];
        else process.env[name] = original[index];
      });
      payments = testPayments(db, provider);
    }
  });

  it('does not charge a zero invoice or let an expired claim write results', async () => {
    const zero = await invoice();
    await db.query("UPDATE invoices SET amount=0, status='paid' WHERE id=$1", [zero.id]);
    await expect(
      payments.charge(zero.token, randomUUID(), { method: 'card', outcome: 'success' }),
    ).rejects.toThrow();
    expect(await count('SELECT count(*) FROM attempts WHERE invoice_id=$1', [zero.id])).toBe(0);
    const inv = await invoice();
    const a = await start(inv.token);
    const stale = await claim(a.attempt.id);
    await db.query(
      "UPDATE outbox SET locked_until=clock_timestamp()-interval '1 second' WHERE id=$1",
      [stale.id],
    );
    await payments.handle(stale);
    expect(await states(a.attempt.id)).toEqual({ attempt: 'pending', invoice: 'pending' });
    expect(
      await count('SELECT count(*) FROM mock_charges WHERE attempt_id=$1', [a.attempt.id]),
    ).toBe(0);
    expect(await count('SELECT count(*) FROM receipts WHERE attempt_id=$1', [a.attempt.id])).toBe(
      0,
    );
    const next = await claim(a.attempt.id);
    await payments.handle(stale);
    await payments.handle(next);
    expect(await states(a.attempt.id)).toEqual({ attempt: 'succeeded', invoice: 'paid' });
  });
});
