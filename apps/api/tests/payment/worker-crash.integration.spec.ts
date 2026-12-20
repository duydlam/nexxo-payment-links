// nexxo-fp: 65936fa5
import { fork, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import type { DataSource } from 'typeorm';
import { expect, it } from 'vitest';
import { OutboxRepository } from '../../src/outbox/outbox.repository';
import { PaymentScan } from '../../src/outbox/payment-scan.service';
import { integration, testDb, testPayments } from '../testing';
import { MockProviderService } from '../../src/payment/provider/mock-provider.service';

type WorkerMessage = {
  stage: 'charged' | 'receipted' | 'claimed' | 'done';
  pid: number;
  job: Awaited<ReturnType<PaymentScan['claim']>>[number];
  prepareCalls: number;
};

const fixture = resolve(__dirname, '../worker-crash.fixture.cjs');

function messageAt(child: ChildProcess, stage: WorkerMessage['stage']): Promise<WorkerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`Worker did not reach ${stage}`)), 20000);
    function finish(error?: Error, message?: WorkerMessage) {
      clearTimeout(timer);
      child.off('message', onMessage);
      child.off('exit', onExit);
      child.off('error', onError);
      if (error) reject(error);
      else if (message) resolve(message);
    }
    function onMessage(message: WorkerMessage) {
      if (message.stage === stage) finish(undefined, message);
      else finish(new Error(`Unexpected worker stage ${message.stage}`));
    }
    function onExit() {
      finish(new Error(`Worker exited before ${stage}`));
    }
    function onError(error: Error) {
      finish(error);
    }
    child.on('message', onMessage);
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
}

async function snapshot(db: DataSource, attemptId: string) {
  return {
    charge: await db.query(
      'SELECT transaction_id,outcome,created_at::text FROM mock_charges WHERE attempt_id=$1',
      [attemptId],
    ),
    receipts: await db.query(
      `SELECT receipt_sequence,transaction_id,outcome,received_at::text,processed_at::text
       FROM receipts WHERE attempt_id=$1 ORDER BY receipt_sequence`,
      [attemptId],
    ),
    attempt: await db.query(
      'SELECT status,transaction_id,finished_at::text FROM attempts WHERE id=$1',
      [attemptId],
    ),
    jobs: await db.query('SELECT status,claim_id FROM outbox WHERE attempt_id=$1 ORDER BY kind', [
      attemptId,
    ]),
    events: await db.query(
      'SELECT event,reason,details FROM audit_events WHERE attempt_id=$1 ORDER BY id',
      [attemptId],
    ),
  };
}

integration('Worker process crashes', () => {
  it.each(['charge', 'receipt'] as const)(
    'takes over after SIGKILL following durable %s',
    async (boundary) => {
      const db = await testDb();
      const children: ChildProcess[] = [];
      try {
        const database = db.options.database;
        if (typeof database !== 'string' || !/^test_[a-f0-9]{32}$/.test(database)) {
          throw new Error('Expected an isolated test database');
        }
        const launch = (mode: 'charge' | 'receipt' | 'takeover') => {
          const child = fork(fixture, [database, mode], {
            execArgv: [],
            env: { NODE_ENV: 'test', OUTBOX_LEASE_MS: mode === 'takeover' ? '15000' : '3000' },
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
          });
          children.push(child);
          return child;
        };
        const payments = testPayments(db, new MockProviderService(db));
        const token = randomBytes(32).toString('hex');
        const [{ id: invoiceId }] = await db.query(
          `WITH m AS (INSERT INTO merchants(email,display_name,password_hash)
             VALUES($1,'Fixture','unused') RETURNING id)
           INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at)
           SELECT id,$2,'Fixture',125,'USD','unpaid',now()+interval '1 hour' FROM m RETURNING id`,
          [randomUUID() + '@example.test', token],
        );
        await payments.charge(token, randomUUID(), { method: 'qr', outcome: 'success' });
        const [{ id: attemptId }] = await db.query('SELECT id FROM attempts WHERE invoice_id=$1', [
          invoiceId,
        ]);
        // Only the provider job is due; keep the timeout outside the test window.
        await db.query("UPDATE attempts SET timeout_at=now()+interval '5 minutes' WHERE id=$1", [
          attemptId,
        ]);
        await db.query(
          `UPDATE outbox SET due_at=CASE WHEN kind='MOCK_PROVIDER_RESULT'
            THEN now()-interval '1 second' ELSE now()+interval '5 minutes' END WHERE attempt_id=$1`,
          [attemptId],
        );

        const a = launch(boundary);
        const paused = await messageAt(a, boundary === 'charge' ? 'charged' : 'receipted');
        expect(paused.pid).toBe(a.pid);
        await stop(a);
        expect(a.signalCode).toBe('SIGKILL');

        const before = await snapshot(db, attemptId);
        expect(before.charge).toHaveLength(1);
        expect(before.receipts).toHaveLength(boundary === 'receipt' ? 1 : 0);
        expect(before.attempt).toMatchObject([{ status: 'pending', transaction_id: null }]);
        expect(before.jobs[0]).toMatchObject({
          status: 'PROCESSING',
          claim_id: paused.job.claim_id,
        });
        expect(await db.query('SELECT status FROM invoices WHERE id=$1', [invoiceId])).toEqual([
          { status: 'pending' },
        ]);
        if (boundary === 'receipt') {
          expect(before.receipts[0]).toMatchObject({
            transaction_id: before.charge[0].transaction_id,
            processed_at: null,
          });
        }

        // Wait for the database lease itself to expire, then let a different process claim.
        await db.query(
          `SELECT pg_sleep(greatest(0,extract(epoch FROM (locked_until-clock_timestamp())))+0.03)
           FROM outbox WHERE id=$1`,
          [paused.job.id],
        );
        const b = launch('takeover');
        const claimed = await messageAt(b, 'claimed');
        expect(claimed.pid).toBe(b.pid);
        expect(claimed.pid).not.toBe(paused.pid);
        expect(claimed.job).toMatchObject({ id: paused.job.id, attempt_id: attemptId });
        expect(claimed.job.claim_id).not.toBe(paused.job.claim_id);

        const scan = new PaymentScan(new OutboxRepository(db), payments);
        const ownedByB = await snapshot(db, attemptId);
        await payments.handle(paused.job);
        await scan.fail(paused.job, 'stale worker');
        expect(await snapshot(db, attemptId)).toEqual(ownedByB);

        const done = messageAt(b, 'done');
        b.send('resume');
        expect((await done).prepareCalls).toBe(boundary === 'charge' ? 1 : 0);
        const exit = b.exitCode === null ? await once(b, 'exit') : [b.exitCode, b.signalCode];
        expect(exit).toEqual([0, null]);

        const after = await snapshot(db, attemptId);
        expect(after.charge).toEqual(before.charge);
        expect(after.receipts).toHaveLength(1);
        expect(after.receipts[0]).toMatchObject({
          transaction_id: before.charge[0].transaction_id,
          outcome: 'success',
        });
        expect(after.receipts[0].processed_at).not.toBeNull();
        if (boundary === 'receipt') {
          expect(after.receipts[0].receipt_sequence).toBe(before.receipts[0].receipt_sequence);
          expect(after.receipts[0].received_at).toBe(before.receipts[0].received_at);
        }
        expect(after.attempt).toMatchObject([
          { status: 'succeeded', transaction_id: before.charge[0].transaction_id },
        ]);
        expect(after.jobs.map((job: { status: string }) => job.status)).toEqual([
          'DONE',
          'SKIPPED',
        ]);
        expect(
          after.events.filter((event: { event: string }) => event.event === 'PAYMENT_SUCCEEDED'),
        ).toHaveLength(1);
        expect(
          after.events.filter((event: { event: string }) => event.event === 'PROVIDER_RECEIPT'),
        ).toHaveLength(1);
        expect(await db.query('SELECT status FROM invoices WHERE id=$1', [invoiceId])).toEqual([
          { status: 'paid' },
        ]);
        await payments.handle(paused.job);
        await scan.fail(paused.job, 'stale worker');
        expect(await snapshot(db, attemptId)).toEqual(after);
      } finally {
        await Promise.all(children.map(stop));
        await db.destroy();
      }
    },
    60000,
  );
});
