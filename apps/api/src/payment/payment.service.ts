// nexxo-fp: 5427e062
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { isPublicToken, publicLinkNotFound } from '../merchant/public-token';
import { audit, lock, requestKey, saveKey, settings } from '../shared';
import { MockProviderService } from './mock-provider.service';
import {
  registrationWait,
  lockForCharge,
  PaymentAdmissionPool,
  type PaymentAdmission,
} from './payment-admission-pool';
import type {
  AttemptStatus,
  InvoiceStatus,
  PaymentCommand,
  PaymentJob,
  PaymentMethod,
  PaymentOutcome,
  PaymentView,
} from './payment.types';

interface InvoiceRow {
  id: string;
  merchant_id: string;
  description: string;
  amount: string;
  currency: string;
  status: InvoiceStatus;
  expires_at: Date;
  merchant_name: string;
}

interface AttemptRow {
  id: string;
  invoice_id: string;
  reference: string;
  method: PaymentMethod;
  outcome: PaymentOutcome;
  status: AttemptStatus;
  created_at: Date;
  timeout_at: Date;
  transaction_id: string | null;
}

interface ReceiptRow {
  receipt_sequence: string;
  transaction_id: string;
  outcome: PaymentOutcome;
  received_at: Date;
  processed_at: Date | null;
}

interface OutboxRow {
  id: string;
  kind: string;
  status: string;
  claim_id: string | null;
  locked_until: Date | null;
  recoveries: number;
}

type Decision = { attemptId: string; initial?: PaymentView } | { rejection: string };

const messages: Record<string, string> = {
  missing_key: 'Idempotency-Key là bắt buộc',
  key_mismatch: 'Idempotency-Key đã được dùng cho yêu cầu khác',
  pending: 'Hóa đơn đang được xử lý',
  paid: 'Hóa đơn đã được thanh toán',
  cancelled: 'Hóa đơn đã bị hủy',
  expired: 'Payment link đã hết hạn',
};

async function databaseTime(tx: EntityManager): Promise<Date> {
  const [row] = await tx.query('SELECT clock_timestamp() AS now');
  return row.now as Date;
}

async function invoiceById(tx: EntityManager, id: string, locked = false): Promise<InvoiceRow> {
  if (locked) {
    await tx.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [id]);
  }
  const [invoice] = await tx.query(
    `SELECT i.*, m.display_name AS merchant_name
       FROM invoices i JOIN merchants m ON m.id = i.merchant_id WHERE i.id = $1`,
    [id],
  );
  if (!invoice) throw publicLinkNotFound();
  return invoice as InvoiceRow;
}

async function invoiceIdForToken(tx: EntityManager, token: string): Promise<string> {
  if (!isPublicToken(token)) throw publicLinkNotFound();
  const [row] = await tx.query('SELECT id FROM invoices WHERE token = $1', [token]);
  if (!row) throw publicLinkNotFound();
  return row.id as string;
}

function rejectionError(reason: string): Error {
  const message = messages[reason] ?? 'Không thể thanh toán hóa đơn';
  return reason === 'missing_key'
    ? new BadRequestException(message)
    : new ConflictException(message);
}

@Injectable()
export class PaymentService {
  constructor(
    private readonly db: DataSource,
    private readonly provider: MockProviderService,
    @Optional() private readonly admissionPool?: PaymentAdmissionPool,
  ) {}

  async charge(
    token: string,
    key: string | undefined,
    command: PaymentCommand,
    receivedAt?: Date,
    admission?: PaymentAdmission,
  ): Promise<PaymentView> {
    const transact = this.admissionPool ?? this.db;
    const decide = async (tx: EntityManager): Promise<Decision> => {
      const invoice = admission?.invoice ?? (await lockForCharge(tx, token));
      if (!invoice) {
        await audit(tx, 'PAYMENT_REJECTED', {
          reason: 'invalid_link',
          details: { actor: 'payer' },
        });
        return { rejection: 'invalid_link' };
      }
      const admittedAt: Date = receivedAt ?? invoice.admitted_at;
      const invoiceId: string = invoice.id;
      const observedPending = invoice.status === 'pending';

      const reject = async (reason: string): Promise<Decision> => {
        await tx.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
        await audit(tx, 'PAYMENT_REJECTED', {
          invoiceId,
          merchantId: invoice.merchant_id,
          reason,
          details: { actor: 'payer', amount: invoice.amount, currency: invoice.currency },
        });
        return { rejection: reason };
      };
      if (!key?.trim()) return reject('missing_key');
      const request = await requestKey(tx, 'payment', key, {
        invoiceId,
        method: command.method,
        outcome: command.outcome,
      });
      if (request.mismatch) return reject('key_mismatch');

      await tx.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      if (request.resultId || request.rejection) {
        await audit(tx, 'PAYMENT_RETRY', {
          invoiceId,
          attemptId: request.resultId,
          merchantId: invoice.merchant_id,
          reason: request.rejection,
          details: { actor: 'payer', amount: invoice.amount, currency: invoice.currency },
        });
        if (request.rejection) return reject(request.rejection);
        if (request.resultId) return { attemptId: request.resultId };
      }

      const current = await invoiceById(tx, invoiceId);
      // A request arriving during a pending attempt is never queued for a later retry.
      const [overlap] = await tx.query(
        `SELECT id FROM attempts WHERE invoice_id = $1 AND created_at <= $2
           AND (finished_at IS NULL OR finished_at > $2) LIMIT 1`,
        [invoiceId, admittedAt],
      );
      let reason: string | undefined;
      if (observedPending || overlap || current.status === 'pending') reason = 'pending';
      else if (current.status !== 'unpaid') reason = current.status;
      else if (admittedAt.getTime() >= current.expires_at.getTime()) reason = 'expired';
      if (reason) {
        await saveKey(tx, request.hash, { rejection: reason });
        return reject(reason);
      }

      const now = await databaseTime(tx);
      const config = settings();
      const id = randomUUID();
      const reference = randomUUID();
      await tx.query(
        `INSERT INTO attempts (id, invoice_id, reference, method, outcome, status, created_at, due_at, timeout_at)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)`,
        [
          id,
          invoiceId,
          reference,
          command.method,
          command.outcome,
          now,
          new Date(now.getTime() + config.delayMs),
          new Date(now.getTime() + config.timeoutMs),
        ],
      );
      await tx.query("UPDATE invoices SET status = 'pending' WHERE id = $1", [invoiceId]);
      await tx.query(
        `INSERT INTO outbox (attempt_id, kind, due_at)
         VALUES ($1, 'MOCK_PROVIDER_RESULT', $2), ($1, 'PAYMENT_TIMEOUT', $3)`,
        [id, new Date(now.getTime() + config.delayMs), new Date(now.getTime() + config.timeoutMs)],
      );
      await saveKey(tx, request.hash, { resultId: id });
      await audit(tx, 'PAYMENT_STARTED', {
        invoiceId,
        attemptId: id,
        merchantId: current.merchant_id,
        details: {
          actor: 'payer',
          before: 'unpaid',
          after: 'pending',
          method: command.method,
          amount: current.amount,
          currency: current.currency,
        },
      });
      return {
        attemptId: id,
        initial: {
          reference,
          status: 'pending',
          invoice: {
            merchantName: current.merchant_name,
            description: current.description,
            amount: current.amount,
            currency: current.currency,
            status: 'pending',
            expiresAt: current.expires_at.toISOString(),
          },
        },
      };
    };
    const decision = admission ? await admission.run(decide) : await transact.transaction(decide);

    if ('rejection' in decision) {
      if (decision.rejection === 'invalid_link') throw publicLinkNotFound();
      if (isPublicToken(token)) {
        const [row] = await this.db.query('SELECT id FROM invoices WHERE token = $1', [token]);
        if (row) await this.refresh(row.id);
      }
      throw rejectionError(decision.rejection);
    }
    if (decision.initial) return decision.initial;
    const [attempt] = await this.db.query('SELECT invoice_id FROM attempts WHERE id = $1', [
      decision.attemptId,
    ]);
    await this.refresh(attempt.invoice_id);
    return this.view(decision.attemptId);
  }

  async readAttempt(token: string, reference: string): Promise<PaymentView> {
    const invoiceId = await invoiceIdForToken(this.db.manager, token);
    const [attempt] = await this.db.query(
      'SELECT id FROM attempts WHERE invoice_id = $1 AND reference = $2',
      [invoiceId, reference],
    );
    if (!attempt) throw new NotFoundException('Không tìm thấy lần thanh toán');
    await this.refresh(invoiceId);
    return this.view(attempt.id);
  }

  private async view(attemptId: string): Promise<PaymentView> {
    // One snapshot prevents mixing a stale attempt with a newer invoice.
    const [invoice] = await this.db.query(
      `SELECT a.reference,a.status AS attempt_status,i.status,i.amount,i.currency,
              i.description,i.expires_at,m.display_name AS merchant_name
       FROM attempts a JOIN invoices i ON i.id=a.invoice_id
       JOIN merchants m ON m.id=i.merchant_id WHERE a.id=$1`,
      [attemptId],
    );
    if (!invoice) throw new NotFoundException('Không tìm thấy lần thanh toán');
    return {
      reference: invoice.reference,
      status: invoice.attempt_status,
      invoice: {
        merchantName: invoice.merchant_name,
        description: invoice.description,
        amount: invoice.amount,
        currency: invoice.currency,
        status: invoice.status,
        expiresAt: invoice.expires_at.toISOString(),
      },
    };
  }

  /** Refreshes an authorized invoice without calling the provider. */
  async refresh(invoiceId: string, source: 'api' | 'sweep' = 'api'): Promise<void> {
    let registrationWindowPassed = false;
    for (;;) {
      const wait = await this.db.transaction(async (tx) => {
        await lock(tx, `intake:${invoiceId}`);
        const [pending] = await tx.query(
          "SELECT id FROM attempts WHERE invoice_id = $1 AND status = 'pending'",
          [invoiceId],
        );
        if (pending) await lock(tx, `receipt:${pending.id}`);
        const invoice = await invoiceById(tx, invoiceId, true);
        if (pending) {
          await this.settleLocked(tx, invoice, pending.id, source);
        } else if (invoice.status === 'unpaid') {
          const now = await databaseTime(tx);
          if (now < invoice.expires_at) return 0;
          // Let requests received before expiry register their shared lock first.
          // Release the exclusive lock while waiting so registration can proceed.
          const remaining = registrationWait(invoice.expires_at, now);
          if (!registrationWindowPassed && remaining > 0) return remaining;
          await tx.query("UPDATE invoices SET status = 'expired' WHERE id = $1", [invoiceId]);
          await audit(tx, 'INVOICE_EXPIRED', {
            invoiceId,
            merchantId: invoice.merchant_id,
            reason: 'link_expired',
            details: {
              actor: source,
              before: 'unpaid',
              after: 'expired',
              amount: invoice.amount,
              currency: invoice.currency,
            },
          });
        }
        return 0;
      });
      if (!wait) return;
      await new Promise((resolve) => setTimeout(resolve, wait));
      registrationWindowPassed = true;
    }
  }

  /** Handles a claimed outbox item. Provider receipts commit before business settlement. */
  async handle(job: PaymentJob): Promise<void> {
    if (job.kind === 'MOCK_PROVIDER_RESULT') {
      // The provider commits its charge independently before receipt delivery.
      // Do not hold a database connection while preparing it.
      const [candidate] = await this.db.query(
        `SELECT a.outcome, EXISTS(SELECT 1 FROM receipts r WHERE r.attempt_id=a.id) AS received
           FROM attempts a JOIN outbox o ON o.attempt_id=a.id
          WHERE a.id=$1 AND o.id=$2 AND o.claim_id=$3
            AND o.status='PROCESSING' AND o.locked_until>clock_timestamp()`,
        [job.attempt_id, job.id, job.claim_id],
      );
      if (candidate && !candidate.received) {
        await this.provider.prepareCharge(job.attempt_id, candidate.outcome);
      }
      await this.db.transaction(async (tx) => {
        await lock(tx, `receipt:${job.attempt_id}`);
        if (!(await this.ownsJob(tx, job))) return;
        const [existing] = await tx.query(
          'SELECT receipt_sequence FROM receipts WHERE attempt_id = $1 LIMIT 1',
          [job.attempt_id],
        );
        if (existing) return;
        if (!candidate) return;
        const result = await this.provider.result(tx, job.attempt_id);
        const receivedAt = await databaseTime(tx);
        if (!(await this.ownsJob(tx, job))) return;
        await tx.query(
          `INSERT INTO receipts (attempt_id, transaction_id, outcome, received_at)
           VALUES ($1, $2, $3, $4)`,
          [job.attempt_id, result.transactionId, result.outcome, receivedAt],
        );
      });
    }
    await this.settle(job.attempt_id, 'worker', job);
  }

  /** Stores one actual provider delivery, including repetitions. Used by provider adapters and tests. */
  async receive(
    attemptId: string,
    transactionId: string,
    outcome: PaymentOutcome,
    receivedAt: Date,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lock(tx, `receipt:${attemptId}`);
      await tx.query(
        `INSERT INTO receipts (attempt_id, transaction_id, outcome, received_at)
         VALUES ($1, $2, $3, $4)`,
        [attemptId, transactionId, outcome, receivedAt],
      );
      await tx.query(
        `UPDATE outbox SET recover_at=NULL
          WHERE attempt_id=$1 AND kind='MOCK_PROVIDER_RESULT'
            AND status IN ('DONE','RECOVERED')`,
        [attemptId],
      );
    });
  }

  /** Applies a stored receipt after a scheduled recovery has been admitted. */
  async recover(attemptId: string, claimId?: string): Promise<void> {
    await this.settle(attemptId, 'recovery', undefined, claimId);
  }

  private async ownsJob(tx: EntityManager, job: PaymentJob): Promise<boolean> {
    const [row] = await tx.query(
      `SELECT id FROM outbox WHERE id = $1 AND attempt_id = $2 AND claim_id = $3
         AND status = 'PROCESSING' FOR UPDATE`,
      [job.id, job.attempt_id, job.claim_id],
    );
    if (!row) return false;
    // Check time after acquiring the row lock, including any time spent waiting.
    const [lease] = await tx.query(
      'SELECT locked_until > clock_timestamp() AS valid FROM outbox WHERE id = $1',
      [job.id],
    );
    return lease?.valid === true;
  }

  private async settle(
    attemptId: string,
    actor: 'worker' | 'recovery',
    job?: PaymentJob,
    recoveryClaimId?: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lock(tx, `receipt:${attemptId}`);
      const [attempt] = await tx.query('SELECT invoice_id FROM attempts WHERE id = $1', [
        attemptId,
      ]);
      if (!attempt) return;
      const invoice = await invoiceById(tx, attempt.invoice_id, true);
      await this.settleLocked(tx, invoice, attemptId, actor, job, recoveryClaimId);
    });
  }

  private async settleLocked(
    tx: EntityManager,
    invoice: InvoiceRow,
    attemptId: string,
    actor: 'api' | 'sweep' | 'worker' | 'recovery',
    job?: PaymentJob,
    recoveryClaimId?: string,
  ): Promise<void> {
    const [attempt] = (await tx.query('SELECT * FROM attempts WHERE id = $1 FOR UPDATE', [
      attemptId,
    ])) as AttemptRow[];
    if (!attempt) return;
    const outbox = (await tx.query(
      'SELECT * FROM outbox WHERE attempt_id = $1 ORDER BY id FOR UPDATE',
      [attemptId],
    )) as OutboxRow[];
    const mock = outbox.find((row) => row.kind === 'MOCK_PROVIDER_RESULT');
    const timeout = outbox.find((row) => row.kind === 'PAYMENT_TIMEOUT');
    if (!mock || !timeout) throw new Error('Payment outbox is incomplete');
    if (job && !(await this.ownsJob(tx, job))) return;
    if (recoveryClaimId) {
      const [claim] = await tx.query(
        `SELECT id FROM outbox WHERE id=$1 AND claim_id=$2
          AND recover_at>clock_timestamp() AND status IN ('FAILED','DONE','RECOVERED')`,
        [mock.id, recoveryClaimId],
      );
      if (!claim) return;
    }

    const maxRecoveries = settings().recoveries;
    if (
      actor !== 'recovery' &&
      mock.status === 'FAILED' &&
      timeout.status === 'FAILED' &&
      Math.max(mock.recoveries, timeout.recoveries) >= maxRecoveries
    ) {
      return;
    }

    const receipts = (await tx.query(
      `SELECT receipt_sequence, transaction_id, outcome, received_at, processed_at
         FROM receipts WHERE attempt_id = $1 ORDER BY received_at, receipt_sequence`,
      [attemptId],
    )) as ReceiptRow[];
    const now = await databaseTime(tx);
    const first = receipts.find((receipt) => !receipt.processed_at);
    const timely = first && first.received_at.getTime() < attempt.timeout_at.getTime();
    if (actor === 'sweep' && mock.status === 'FAILED' && timeout.status === 'FAILED' && timely) {
      return;
    }
    if (attempt.status === 'pending') {
      if (!timely && now < attempt.timeout_at && !first) return;
      if (invoice.status !== 'pending') return;
      const outcome = timely ? first.outcome : undefined;
      const status: AttemptStatus = outcome === 'success' ? 'succeeded' : 'failed';
      const invoiceStatus: InvoiceStatus =
        status === 'succeeded' ? 'paid' : now >= invoice.expires_at ? 'expired' : 'unpaid';
      const reason = timely ? 'provider_result' : 'timeout';
      await tx.query(
        `UPDATE attempts SET status = $2, transaction_id = $3, finished_at = clock_timestamp()
         WHERE id = $1`,
        [attemptId, status, timely ? first.transaction_id : null],
      );
      await tx.query('UPDATE invoices SET status = $2 WHERE id = $1', [invoice.id, invoiceStatus]);
      if (timely) {
        if (mock.status === 'FAILED') {
          await this.recoverOutbox(tx, mock.id, invoice, attemptId, actor);
        } else {
          await this.finishOutbox(tx, mock.id, 'DONE');
        }
        await this.finishOutbox(tx, timeout.id, 'SKIPPED');
      } else {
        if (timeout.status === 'FAILED') {
          await this.recoverOutbox(tx, timeout.id, invoice, attemptId, actor);
        } else {
          await this.finishOutbox(tx, timeout.id, 'DONE');
        }
      }
      await audit(tx, status === 'succeeded' ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_FAILED', {
        invoiceId: invoice.id,
        attemptId,
        merchantId: invoice.merchant_id,
        reason,
        details: {
          actor,
          before: 'pending',
          after: status,
          invoiceBefore: 'pending',
          invoiceAfter: invoiceStatus,
          method: attempt.method,
          amount: invoice.amount,
          currency: invoice.currency,
          transactionId: timely ? first.transaction_id : undefined,
          receivedAt: timely ? first.received_at.toISOString() : undefined,
        },
      });
      attempt.status = status;
      if (timely) attempt.transaction_id = first.transaction_id;
    }

    // Failed provider jobs with late receipts are left for bounded recovery.
    if (mock.status === 'FAILED' && actor !== 'recovery' && !timely) return;
    const seen = new Set<string>();
    let successfulTransaction: string | null =
      attempt.status === 'succeeded' ? attempt.transaction_id : null;
    for (const receipt of receipts) {
      const identity = `${receipt.transaction_id}:${receipt.outcome}`;
      if (receipt.processed_at) {
        seen.add(identity);
        if (receipt.outcome === 'success' && successfulTransaction === null) {
          successfulTransaction = receipt.transaction_id;
        }
        continue;
      }
      const duplicate = seen.has(identity);
      let reason = 'provider_result';
      if (duplicate) {
        reason = 'duplicate_receipt';
      } else if (receipt.outcome === 'success') {
        if (successfulTransaction !== null && successfulTransaction !== receipt.transaction_id) {
          reason = 'Potential Duplicate Payment';
        } else if (
          attempt.status === 'failed' ||
          (attempt.transaction_id !== null && attempt.transaction_id !== receipt.transaction_id)
        ) {
          reason = 'Late Success';
        }
        successfulTransaction ??= receipt.transaction_id;
      }
      if (reason === 'Late Success' || reason === 'Potential Duplicate Payment') {
        await tx.query(
          `INSERT INTO reconciliations (attempt_id, transaction_id, reason)
           VALUES ($1, $2, $3) ON CONFLICT (attempt_id, transaction_id) DO NOTHING`,
          [attemptId, receipt.transaction_id, reason],
        );
      }
      await tx.query(
        'UPDATE receipts SET processed_at = clock_timestamp() WHERE receipt_sequence = $1',
        [receipt.receipt_sequence],
      );
      await audit(tx, 'PROVIDER_RECEIPT', {
        invoiceId: invoice.id,
        attemptId,
        merchantId: invoice.merchant_id,
        reason,
        details: {
          actor: 'mock_provider',
          outcome: receipt.outcome,
          transactionId: receipt.transaction_id,
          receivedAt: receipt.received_at.toISOString(),
          receiptSequence: receipt.receipt_sequence,
          amount: invoice.amount,
          currency: invoice.currency,
        },
      });
      seen.add(identity);
    }
    if (job?.kind === 'MOCK_PROVIDER_RESULT') {
      await this.finishOutbox(tx, mock.id, 'DONE');
    } else if (actor === 'recovery' && mock.status === 'FAILED' && receipts.length) {
      await this.recoverOutbox(tx, mock.id, invoice, attemptId, actor);
    }
  }

  private async recoverOutbox(
    tx: EntityManager,
    id: string,
    invoice: InvoiceRow,
    attemptId: string,
    actor: 'api' | 'sweep' | 'worker' | 'recovery',
  ): Promise<void> {
    // The conditional update also prevents a second event when settlement
    // reaches this record twice in the same transaction.
    const [row] = await tx.query(
      `WITH changed AS (
         UPDATE outbox SET status='RECOVERED', claim_id=NULL, locked_until=NULL
          WHERE id=$1 AND status='FAILED'
          RETURNING kind, retries, recoveries, last_error
       ) SELECT * FROM changed`,
      [id],
    );
    if (!row) return;
    await audit(tx, 'OUTBOX_RECOVERED', {
      invoiceId: invoice.id,
      attemptId,
      merchantId: invoice.merchant_id,
      reason: row.kind === 'PAYMENT_TIMEOUT' ? 'timeout_recovered' : 'provider_result_recovered',
      details: {
        actor: actor === 'api' ? 'api' : 'worker',
        source: actor === 'api' ? 'api' : 'worker',
        recoveredAt: (await databaseTime(tx)).toISOString(),
        outboxId: id,
        kind: row.kind,
        before: 'FAILED',
        after: 'RECOVERED',
        retries: row.retries,
        recoveries: row.recoveries,
        lastError: row.last_error,
        amount: invoice.amount,
        currency: invoice.currency,
      },
    });
  }

  private async finishOutbox(
    tx: EntityManager,
    id: string,
    status: 'DONE' | 'SKIPPED',
  ): Promise<void> {
    await tx.query(
      'UPDATE outbox SET status = $2, claim_id = NULL, locked_until = NULL WHERE id = $1',
      [id, status],
    );
  }
}
