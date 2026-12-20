// nexxo-fp: 23debc86
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';

import { AUDIT_EVENT } from '../../audit/audit.constants';
import { audit } from '../../audit/audit.repository';
import { paymentSettings, type PaymentSettings, settings } from '../../config/payment-settings';
import { INVOICE_STATUS } from '../../invoice/invoice.constants';
import { databaseTime } from '../../persistence/database-time';
import { requestKey, saveKey } from '../../persistence/request-key.repository';

import { PaymentAdmissionPool } from './payment-admission-pool';
import { lockForCharge, type AdmittedInvoice } from './payment-admission.repository';
import type { PaymentAdmission } from './payment-admission.transaction';
import { ATTEMPT_STATUS, PAYMENT_REJECTION } from '../payment.constants';
import {
  lockInvoice,
  overlappingAttempt,
  invoiceById,
  insertAttempt,
  type InvoiceRow,
} from '../payment.repository';
import type { PaymentCommand, PaymentView } from '../payment.types';

type Decision = { attemptId: string; initial?: PaymentView } | { rejection: string };
type RequestKey = Awaited<ReturnType<typeof requestKey>>;
interface ChargeContext {
  tx: EntityManager;
  invoice: AdmittedInvoice;
  admittedAt: Date;
  command: PaymentCommand;
}

@Injectable()
export class PaymentAdmissionService {
  constructor(
    @Inject(PaymentAdmissionPool)
    private readonly admissionPool: Pick<PaymentAdmissionPool, 'transaction'>,
    @Inject(paymentSettings.KEY) private readonly paymentConfig: PaymentSettings = settings(),
  ) {}

  async admit(
    token: string,
    key: string | undefined,
    command: PaymentCommand,
    receivedAt?: Date,
    admission?: PaymentAdmission,
  ): Promise<Decision> {
    const decide = async (tx: EntityManager): Promise<Decision> => {
      const invoice = admission?.invoice ?? (await lockForCharge(tx, token));
      if (!invoice) {
        const reason = PAYMENT_REJECTION.INVALID_LINK;
        await audit(tx, AUDIT_EVENT.PAYMENT_REJECTED, { reason, details: { actor: 'payer' } });
        return { rejection: reason };
      }
      return this.decide(
        { tx, invoice, command, admittedAt: receivedAt ?? invoice.admitted_at },
        key,
      );
    };
    return admission ? admission.run(decide) : this.admissionPool.transaction(decide);
  }

  private async decide(ctx: ChargeContext, key?: string): Promise<Decision> {
    const { tx, invoice, command } = ctx;
    if (!key?.trim()) return this.reject(ctx, PAYMENT_REJECTION.MISSING_KEY);
    const request = await requestKey(tx, 'payment', key, {
      invoiceId: invoice.id,
      method: command.method,
      outcome: command.outcome,
    });
    if (request.mismatch) return this.reject(ctx, PAYMENT_REJECTION.KEY_MISMATCH);
    await lockInvoice(tx, invoice.id);
    if (request.resultId || request.rejection) return this.replay(ctx, request);
    const current = await invoiceById(tx, invoice.id);
    const reason = await this.rejectionReason(ctx, current);
    if (reason) {
      await saveKey(tx, request.hash, { rejection: reason });
      return this.recordRejection(ctx, reason);
    }
    return this.startAttempt(ctx, current, request.hash);
  }

  private async rejectionReason(
    { tx, invoice, admittedAt }: ChargeContext,
    current: InvoiceRow,
  ): Promise<string | undefined> {
    // A charge observed during another attempt cannot become a later retry.
    if (
      invoice.status === INVOICE_STATUS.PENDING ||
      current.status === INVOICE_STATUS.PENDING ||
      (await overlappingAttempt(tx, invoice.id, admittedAt))
    )
      return INVOICE_STATUS.PENDING;
    if (current.status !== INVOICE_STATUS.UNPAID) return current.status;
    if (admittedAt >= current.expires_at) return INVOICE_STATUS.EXPIRED;
    return undefined;
  }

  private auditContext({ invoice }: ChargeContext) {
    return {
      invoiceId: invoice.id,
      merchantId: invoice.merchant_id,
      details: { actor: 'payer', amount: invoice.amount, currency: invoice.currency },
    };
  }

  private async replay(ctx: ChargeContext, request: RequestKey): Promise<Decision> {
    await audit(ctx.tx, AUDIT_EVENT.PAYMENT_RETRY, {
      ...this.auditContext(ctx),
      attemptId: request.resultId,
      reason: request.rejection,
    });
    if (request.rejection) return this.recordRejection(ctx, request.rejection);
    if (!request.resultId) throw new Error('Missing stored attempt');
    return { attemptId: request.resultId };
  }

  private async reject(ctx: ChargeContext, reason: string): Promise<Decision> {
    await lockInvoice(ctx.tx, ctx.invoice.id);
    return this.recordRejection(ctx, reason);
  }

  private async recordRejection(ctx: ChargeContext, reason: string): Promise<Decision> {
    await audit(ctx.tx, AUDIT_EVENT.PAYMENT_REJECTED, { ...this.auditContext(ctx), reason });
    return { rejection: reason };
  }

  private async startAttempt(
    ctx: ChargeContext,
    current: InvoiceRow,
    hash: string,
  ): Promise<Decision> {
    const { tx, command } = ctx;
    const now = await databaseTime(tx);
    const id = randomUUID();
    const reference = randomUUID();
    await insertAttempt(tx, current.id, command, id, reference, now, this.paymentConfig);
    await saveKey(tx, hash, { resultId: id });
    const fields = this.auditContext(ctx);
    await audit(tx, AUDIT_EVENT.PAYMENT_STARTED, {
      ...fields,
      attemptId: id,
      details: {
        ...fields.details,
        before: INVOICE_STATUS.UNPAID,
        after: INVOICE_STATUS.PENDING,
        method: command.method,
      },
    });
    return { attemptId: id, initial: this.pendingView(current, reference) };
  }

  private pendingView(invoice: InvoiceRow, reference: string): PaymentView {
    return {
      reference,
      status: ATTEMPT_STATUS.PENDING,
      invoice: {
        merchantName: invoice.merchant_name,
        description: invoice.description,
        amount: invoice.amount,
        currency: invoice.currency,
        status: INVOICE_STATUS.PENDING,
        expiresAt: invoice.expires_at.toISOString(),
      },
    };
  }
}
