// nexxo-fp: 32cf50b8
import { Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { audit, requestKey, saveKey, settings } from '../shared';
import {
  lockForCharge,
  PaymentAdmissionPool,
  type PaymentAdmission,
} from './payment-admission-pool';
import {
  lockInvoice,
  overlappingAttempt,
  invoiceById,
  databaseTime,
  insertAttempt,
} from './payment.repository';
import type { PaymentCommand, PaymentView } from './payment.types';
type Decision = { attemptId: string; initial?: PaymentView } | { rejection: string };

@Injectable()
export class PaymentAdmissionService {
  constructor(
    private readonly db: DataSource,
    @Optional() private readonly admissionPool?: PaymentAdmissionPool,
  ) {}
  async admit(
    token: string,
    key: string | undefined,
    command: PaymentCommand,
    receivedAt?: Date,
    admission?: PaymentAdmission,
  ): Promise<Decision> {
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
        await lockInvoice(tx, invoiceId);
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

      await lockInvoice(tx, invoiceId);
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
      const overlap = await overlappingAttempt(tx, invoiceId, admittedAt);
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
      await insertAttempt(tx, invoiceId, command, id, reference, now, config);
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

    return admission ? admission.run(decide) : transact.transaction(decide);
  }
}
