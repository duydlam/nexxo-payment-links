// nexxo-fp: adf443f9
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { DataSource, type EntityManager } from 'typeorm';

import { AUDIT_EVENT } from '../audit/audit.constants';
import { audit } from '../audit/audit.repository';

import { PaymentService } from '../payment/payment.service';
import { databaseTime } from '../persistence/database-time';
import { lock } from '../persistence/transaction-lock';

import { INVOICE_STATUS, INVOICE_ERROR } from './invoice.constants';
import { expireInvoice, expiryDecision } from './invoice-expiry';
import { InvoiceRepository, setInvoiceStatus } from './invoice.repository';
import type { Invoice } from './invoice.types';

type Cancellation = { row: Invoice } | { error: string };
type PendingCancellation = Cancellation | { wait: number };

@Injectable()
export class InvoiceCancellationService {
  constructor(
    private readonly db: DataSource,
    private readonly payments: PaymentService,
    private readonly invoices: InvoiceRepository,
  ) {}

  async cancel(merchantId: string, id: string): Promise<Invoice> {
    await this.checkOwner(merchantId, id);
    await this.payments.refresh(id);
    const first = await this.decide(merchantId, id, false);
    if (!('wait' in first)) return this.result(first);
    // Let pre-expiry requests register outside the transaction. Only one wait is permitted.
    await delay(first.wait);
    return this.result(await this.decide(merchantId, id, true));
  }

  private result(decision: Cancellation): Invoice {
    if ('error' in decision) throw new ConflictException(decision.error);
    return decision.row;
  }

  private async checkOwner(merchantId: string, id: string): Promise<void> {
    try {
      await this.invoices.assertOwned(this.db.manager, merchantId, id);
    } catch (error) {
      if (error instanceof NotFoundException) {
        await audit(this.db.manager, AUDIT_EVENT.INVOICE_CANCEL_REJECTED, {
          merchantId,
          reason: 'invoice_not_found',
          details: { actor: 'merchant' },
        });
      }
      throw error;
    }
  }
  private decide(merchantId: string, id: string, waited: true): Promise<Cancellation>;
  private decide(merchantId: string, id: string, waited: false): Promise<PendingCancellation>;
  private decide(merchantId: string, id: string, waited: boolean): Promise<PendingCancellation> {
    return this.db.transaction(async (tx) => {
      await lock(tx, 'intake:' + id);
      const row = await this.invoices.owned(tx, merchantId, id, true);
      if (row.status === INVOICE_STATUS.CANCELLED) {
        await audit(tx, AUDIT_EVENT.INVOICE_CANCEL_RETRY, this.unchanged(merchantId, row));
        return { row };
      }
      if (row.status !== INVOICE_STATUS.UNPAID) {
        const reason = {
          [INVOICE_STATUS.PAID]: INVOICE_ERROR.PAID,
          [INVOICE_STATUS.PENDING]: INVOICE_ERROR.PENDING,
          [INVOICE_STATUS.EXPIRED]: INVOICE_ERROR.EXPIRED,
        }[row.status];
        return this.reject(tx, merchantId, row, reason);
      }
      const now = await databaseTime(tx);
      const decision = expiryDecision(row.expiresAt, now, waited);
      if (decision.wait) return { wait: decision.wait };
      if (decision.expired) {
        await expireInvoice(tx, merchantId, row, 'system');
        return this.reject(
          tx,
          merchantId,
          { ...row, status: INVOICE_STATUS.EXPIRED },
          INVOICE_ERROR.EXPIRED,
        );
      }
      return this.transition(tx, merchantId, row);
    });
  }

  private unchanged(merchantId: string, row: Invoice) {
    return {
      merchantId,
      invoiceId: row.id,
      details: {
        actor: 'merchant',
        before: row.status,
        after: row.status,
        amount: row.amount,
        currency: row.currency,
      },
    };
  }

  private async reject(
    tx: EntityManager,
    merchantId: string,
    row: Invoice,
    reason: string,
  ): Promise<Cancellation> {
    await audit(tx, AUDIT_EVENT.INVOICE_CANCEL_REJECTED, {
      ...this.unchanged(merchantId, row),
      reason,
    });
    return { error: reason };
  }

  private async transition(
    tx: EntityManager,
    merchantId: string,
    row: Invoice,
  ): Promise<Cancellation> {
    const status = INVOICE_STATUS.CANCELLED;
    await setInvoiceStatus(tx, row.id, status);
    const changed = { ...row, status };
    await audit(tx, AUDIT_EVENT.INVOICE_CANCELLED, {
      merchantId,
      invoiceId: row.id,

      details: {
        actor: 'merchant',
        before: row.status,
        after: status,
        amount: row.amount,
        currency: row.currency,
      },
    });

    return { row: changed };
  }
}
