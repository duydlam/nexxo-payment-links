// nexxo-fp: 76e937ec
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { InvoiceCancellationService } from '../src/invoice/invoice-cancellation.service';
import { InvoiceRepository } from '../src/invoice/invoice.repository';
import { InvoiceService } from '../src/invoice/invoice.service';
import { MockProviderService } from '../src/payment/provider/mock-provider.service';
import { PaymentService } from '../src/payment/payment.service';
import { integration, testDb, testPayments } from './testing';

integration('payment link boundaries', () => {
  let admin: DataSource;
  let db: DataSource;
  let merchant: InvoiceService;
  let payments: PaymentService;
  let merchantId: string;
  const cutoff = new Date('2030-01-01T00:00:00.000Z');
  const input = { amount: '100', currency: 'VND' as const, description: 'Boundary' };
  const command = { method: 'card' as const, outcome: 'success' as const };

  async function clock(instant: Date) {
    await db.query('UPDATE controlled_clock.instant SET value=$1', [instant]);
  }

  beforeAll(async () => {
    admin = await testDb();
    await admin.query(`CREATE SCHEMA controlled_clock;
      CREATE TABLE controlled_clock.instant (value timestamptz NOT NULL);
      INSERT INTO controlled_clock.instant VALUES ('2030-01-01T00:00:00Z');
      CREATE FUNCTION controlled_clock.clock_timestamp() RETURNS timestamptz
      LANGUAGE sql VOLATILE AS 'SELECT value FROM controlled_clock.instant';`);
    // Explicitly place pg_catalog last so service SQL uses the controlled clock.
    db = await new DataSource({
      ...admin.options,
      extra: { options: '-c search_path=controlled_clock,public,pg_catalog' },
    }).initialize();
    const [probe] = await db.query('SELECT clock_timestamp() AS now');
    expect(probe.now).toEqual(cutoff);
    const [row] = await db.query(
      "INSERT INTO merchants(email,display_name,password_hash) VALUES ('boundary@example.test','Boundary','unused') RETURNING id",
    );
    merchantId = row.id;
    payments = testPayments(db, new MockProviderService(db));
    const repository = new InvoiceRepository();
    merchant = new InvoiceService(
      db,
      payments,
      repository,
      new InvoiceCancellationService(db, payments, repository),
    );
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (admin?.isInitialized) await admin.destroy();
  });

  async function invoice(key: string) {
    await clock(new Date(cutoff.getTime() - 1000));
    const result = await merchant.create(merchantId, key, input);
    await db.query('UPDATE invoices SET expires_at=$1 WHERE id=$2', [cutoff, result.id]);
    return result;
  }

  it.each([-1, 0, 1])('checks a new request at expiry %+i ms', async (offset) => {
    const item = await invoice('expiry-' + offset);
    await clock(new Date(cutoff.getTime() + offset));
    const charge = payments.charge(item.token, 'expiry-payment-' + offset, command);
    if (offset < 0) {
      await expect(charge).resolves.toMatchObject({ status: 'pending' });
    } else {
      await expect(charge).rejects.toThrow('Payment link đã hết hạn');
    }
    const [{ count }] = await db.query('SELECT count(*) FROM attempts WHERE invoice_id=$1', [
      item.id,
    ]);
    expect(count).toBe(offset < 0 ? '1' : '0');
    expect((await merchant.get(merchantId, item.id)).status).toBe(
      offset < 0 ? 'pending' : 'expired',
    );
  });

  async function waitForIntake(id: string, shared: boolean) {
    // Probe with an incompatible transaction lock until the service owns its lock.
    const fn = shared ? 'pg_try_advisory_xact_lock' : 'pg_try_advisory_xact_lock_shared';
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const [row] = await db.query(`SELECT ${fn}(hashtextextended($1,0)) AS acquired`, [
        'intake:' + id,
      ]);
      if (!row.acquired) return;
    }
    throw new Error('Service did not acquire intake lock');
  }

  it.each([25000, 29999, 30000, 30001])(
    'starts the timeout clock after 10s of lock contention, result at %i ms',
    async (elapsed) => {
      const item = await invoice('delay-' + elapsed);
      const blocker = db.createQueryRunner();
      await blocker.connect();
      await blocker.startTransaction();
      try {
        await blocker.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [item.id]);
        const admittedAt = new Date(cutoff.getTime() - 1);
        await clock(admittedAt);
        const admitted = payments.charge(item.token, 'clock-' + elapsed, command);
        await waitForIntake(item.id, true);
        const started = new Date(admittedAt.getTime() + 10000);
        await clock(started);
        await blocker.commitTransaction();
        const view = await admitted;
        const [attempt] = await db.query('SELECT id,created_at FROM attempts WHERE reference=$1', [
          view.reference,
        ]);
        expect(attempt.created_at).toEqual(started);
        const received = new Date(started.getTime() + elapsed);
        await clock(received);
        await payments.receive(attempt.id, 'clock-' + elapsed, 'success', received);
        const result = await payments.readAttempt(item.token, view.reference);
        const timely = elapsed < 30000;
        expect(result.status).toBe(timely ? 'succeeded' : 'failed');
        expect(result.invoice.status).toBe(timely ? 'paid' : 'expired');
        expect(
          await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [attempt.id]),
        ).toEqual(timely ? [] : [{ reason: 'Late Success' }]);
      } finally {
        if (blocker.isTransactionActive) await blocker.rollbackTransaction();
        await blocker.release();
      }
    },
  );

  it.each(['cancel', 'charge'] as const)(
    'serializes %s first against the other operation',
    async (first) => {
      const item = await invoice('order-' + first);
      const blocker = db.createQueryRunner();
      await blocker.connect();
      await blocker.startTransaction();
      try {
        await blocker.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [item.id]);
        // A fresh invoice needs no refresh. Skip that preliminary read so the
        // cancellation transaction itself can be held at the invoice row.
        if (first === 'cancel') vi.spyOn(payments, 'refresh').mockResolvedValueOnce();
        const cancel = () => merchant.cancel(merchantId, item.id);
        const charge = () => payments.charge(item.token, 'order-payment-' + first, command);
        const winner = first === 'cancel' ? cancel() : charge();
        await waitForIntake(item.id, first === 'charge');
        const loser = first === 'cancel' ? charge() : cancel();
        // Attach rejection handlers before releasing the blocker.
        const results = Promise.allSettled([winner, loser]);
        await blocker.commitTransaction();
        const [a, b] = await results;
        expect(a.status).toBe('fulfilled');
        expect(b.status).toBe('rejected');
        const [row] = await db.query('SELECT status FROM invoices WHERE id=$1', [item.id]);
        const [{ count }] = await db.query('SELECT count(*) FROM attempts WHERE invoice_id=$1', [
          item.id,
        ]);
        expect(row.status).toBe(first === 'cancel' ? 'cancelled' : 'pending');
        expect(count).toBe(first === 'cancel' ? '0' : '1');
      } finally {
        vi.restoreAllMocks();
        if (blocker.isTransactionActive) await blocker.rollbackTransaction();
        await blocker.release();
      }
    },
  );

  it('counts every replay and rejection without creating extra work', async () => {
    const item = await invoice('replay');
    await merchant.create(merchantId, 'replay', input);
    await merchant.create(merchantId, 'replay', input);
    for (let i = 0; i < 2; i++) {
      await expect(
        merchant.create(merchantId, 'replay', { ...input, description: 'Changed' }),
      ).rejects.toThrow();
      await expect(merchant.create(merchantId, undefined, input)).rejects.toThrow();
    }
    await payments.charge(item.token, 'replay-payment', command);
    await payments.charge(item.token, 'replay-payment', command);
    await payments.charge(item.token, 'replay-payment', command);
    for (let i = 0; i < 2; i++) {
      await expect(
        payments.charge(item.token, 'replay-payment', { ...command, outcome: 'fail' }),
      ).rejects.toThrow();
      await expect(payments.charge(item.token, undefined, command)).rejects.toThrow();
      await expect(payments.charge(item.token, 'blocked-payment', command)).rejects.toThrow();
    }
    const events: { event: string; reason: string | null; count: string }[] = await db.query(
      'SELECT event,reason,count(*) FROM audit_events WHERE invoice_id=$1 OR (merchant_id=$2 AND invoice_id IS NULL) GROUP BY event,reason',
      [item.id, merchantId],
    );
    const count = (event: string, reason: string | null) =>
      Number(events.find((row) => row.event === event && row.reason === reason)?.count ?? 0);
    expect(count('INVOICE_CREATE_RETRY', null)).toBe(2);
    expect(count('INVOICE_CREATE_REJECTED', 'Idempotency key đã dùng với nội dung khác')).toBe(2);
    expect(count('INVOICE_CREATE_REJECTED', 'Idempotency-Key là bắt buộc')).toBe(2);
    expect(count('PAYMENT_RETRY', null)).toBe(2);
    expect(count('PAYMENT_RETRY', 'pending')).toBe(1);
    expect(count('PAYMENT_REJECTED', 'key_mismatch')).toBe(2);
    expect(count('PAYMENT_REJECTED', 'missing_key')).toBe(2);
    expect(count('PAYMENT_REJECTED', 'pending')).toBe(2);
    const [{ attempts, outbox }] = await db.query(
      `SELECT (SELECT count(*) FROM attempts WHERE invoice_id=$1) AS attempts,
              (SELECT count(*) FROM outbox o JOIN attempts a ON a.id=o.attempt_id WHERE a.invoice_id=$1) AS outbox`,
      [item.id],
    );
    expect([attempts, outbox]).toEqual(['1', '2']);
  });

  it('records every expired payment rejection without starting work or exposing secrets', async () => {
    const item = await invoice('expired-audit');
    await clock(cutoff);
    for (const key of ['expired-secret-a', 'expired-secret-b']) {
      await expect(payments.charge(item.token, key, command)).rejects.toThrow();
    }
    // Replaying a rejected request also records the rejection again.
    await expect(payments.charge(item.token, 'expired-secret-a', command)).rejects.toThrow();
    const events = await db.query(
      'SELECT event,reason,details FROM audit_events WHERE invoice_id=$1 ORDER BY id',
      [item.id],
    );
    const rejected = events.filter((row: { event: string }) => row.event === 'PAYMENT_REJECTED');
    expect(rejected).toEqual(
      Array(3).fill({
        event: 'PAYMENT_REJECTED',
        reason: 'expired',
        details: { actor: 'payer', amount: '100', currency: 'VND' },
      }),
    );
    expect(events.filter((row: { event: string }) => row.event === 'PAYMENT_RETRY')).toHaveLength(
      1,
    );
    expect(JSON.stringify(events)).not.toContain(item.token);
    expect(JSON.stringify(events)).not.toContain('expired-secret');
    const [work] = await db.query(
      `SELECT (SELECT count(*) FROM attempts WHERE invoice_id=$1) AS attempts,
              (SELECT count(*) FROM outbox o JOIN attempts a ON a.id=o.attempt_id WHERE a.invoice_id=$1) AS outbox`,
      [item.id],
    );
    expect(work).toEqual({ attempts: '0', outbox: '0' });
  });

  async function rejectAudit(event: string, operation: () => Promise<void>) {
    await db.query(`CREATE FUNCTION reject_boundary_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.event = TG_ARGV[0] THEN RAISE EXCEPTION 'Test audit rollback'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER reject_boundary_audit BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION reject_boundary_audit('${event}');`);
    try {
      await operation();
    } finally {
      await db.query(
        'DROP TRIGGER reject_boundary_audit ON audit_events; DROP FUNCTION reject_boundary_audit()',
      );
    }
  }

  it.each(['cancel', 'expire'] as const)(
    'rolls back the %s transition and its audit together',
    async (action) => {
      const item = await invoice('rollback-' + action);
      if (action === 'expire') await clock(cutoff);
      const event = action === 'cancel' ? 'INVOICE_CANCELLED' : 'INVOICE_EXPIRED';
      const transition = () =>
        action === 'cancel' ? merchant.cancel(merchantId, item.id) : payments.refresh(item.id);
      await rejectAudit(event, async () => {
        await expect(transition()).rejects.toThrow('Test audit rollback');
        const [row] = await db.query('SELECT status FROM invoices WHERE id=$1', [item.id]);
        expect(row.status).toBe('unpaid');
        const [{ count }] = await db.query(
          'SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event=$2',
          [item.id, event],
        );
        expect(count).toBe('0');
      });
      await transition();
      await transition();
      const [row] = await db.query('SELECT status FROM invoices WHERE id=$1', [item.id]);
      expect(row.status).toBe(action === 'cancel' ? 'cancelled' : 'expired');
      const events = await db.query(
        'SELECT details FROM audit_events WHERE invoice_id=$1 AND event=$2',
        [item.id, event],
      );
      expect(events).toHaveLength(1);
      expect(events[0].details).toMatchObject({
        before: 'unpaid',
        after: action === 'cancel' ? 'cancelled' : 'expired',
        amount: '100',
        currency: 'VND',
      });
    },
  );

  it('records expiration and rejection once when expiry occurs before cancellation takes its lock', async () => {
    const item = await invoice('cancel-at-expiry');
    await clock(cutoff);
    // Simulate expiry after the preliminary refresh but before the cancellation lock.
    const refresh = vi.spyOn(payments, 'refresh').mockResolvedValueOnce();
    try {
      await expect(merchant.cancel(merchantId, item.id)).rejects.toThrow('Invoice đã hết hạn');
    } finally {
      refresh.mockRestore();
    }
    const events = await db.query(
      'SELECT event,reason,details FROM audit_events WHERE invoice_id=$1 AND event IN ($2,$3) ORDER BY id',
      [item.id, 'INVOICE_EXPIRED', 'INVOICE_CANCEL_REJECTED'],
    );
    expect(events).toEqual([
      {
        event: 'INVOICE_EXPIRED',
        reason: 'link_expired',
        details: {
          actor: 'system',
          before: 'unpaid',
          after: 'expired',
          amount: '100',
          currency: 'VND',
        },
      },
      {
        event: 'INVOICE_CANCEL_REJECTED',
        reason: 'Invoice đã hết hạn',
        details: {
          actor: 'merchant',
          before: 'expired',
          after: 'expired',
          amount: '100',
          currency: 'VND',
        },
      },
    ]);
  });

  it('rolls back creation and payment start when their audit cannot be written', async () => {
    const counts = async () => {
      const [row] = await db.query(
        `SELECT (SELECT count(*) FROM invoices) AS invoices,
                (SELECT count(*) FROM attempts) AS attempts,
                (SELECT count(*) FROM outbox) AS outbox,
                (SELECT count(*) FROM request_keys) AS keys,
                (SELECT count(*) FROM audit_events) AS audit`,
      );
      return row;
    };
    const beforeCreate = await counts();
    await rejectAudit('INVOICE_CREATED', async () => {
      await expect(merchant.create(merchantId, 'rollback-create', input)).rejects.toThrow(
        'Test audit rollback',
      );
      expect(await counts()).toEqual(beforeCreate);
    });
    const item = await merchant.create(merchantId, 'rollback-create', input);
    const beforeCharge = await counts();
    await rejectAudit('PAYMENT_STARTED', async () => {
      await expect(payments.charge(item.token, 'rollback-charge', command)).rejects.toThrow(
        'Test audit rollback',
      );
      expect(await counts()).toEqual(beforeCharge);
      const [row] = await db.query('SELECT status FROM invoices WHERE id=$1', [item.id]);
      expect(row.status).toBe('unpaid');
    });
    await expect(payments.charge(item.token, 'rollback-charge', command)).resolves.toMatchObject({
      status: 'pending',
    });
    const events = await db.query(
      "SELECT event FROM audit_events WHERE invoice_id=$1 AND event IN ('INVOICE_CREATED','PAYMENT_STARTED') ORDER BY id",
      [item.id],
    );
    expect(events).toEqual([{ event: 'INVOICE_CREATED' }, { event: 'PAYMENT_STARTED' }]);
  });
});
