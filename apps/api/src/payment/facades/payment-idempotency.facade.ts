// nexxo-fp: e1f41e24
import { Injectable, ServiceUnavailableException } from '@nestjs/common';

import { payloadHash } from '../../cache/idempotency.util';
import {
  PaymentAdmissionService,
  type ChargeContext,
  type PaymentDecision,
  type StoredPaymentDecision,
} from '../admission/payment-admission.service';
import type { PaymentAdmission } from '../admission/payment-admission.transaction';
import { PaymentCacheService } from '../cache/payment-cache.service';
import { ADMISSION_UNAVAILABLE_MESSAGE, PAYMENT_REJECTION } from '../payment.constants';
import { lockInvoice, paymentAttemptForInvoice } from '../payment.repository';
import { PaymentService } from '../payment.service';
import type { PaymentCommand, PaymentView } from '../payment.types';

@Injectable()
export class PaymentIdempotencyFacade {
  constructor(
    private readonly admission: PaymentAdmissionService,
    private readonly payments: PaymentService,
    private readonly cache: PaymentCacheService,
  ) {}

  async charge(
    token: string,
    key: string | undefined,
    command: PaymentCommand,
    receivedAt?: Date,
    admission?: PaymentAdmission,
  ): Promise<PaymentView> {
    const stored: { snapshot?: StoredPaymentDecision } = {};
    let hit = false;
    let decision: PaymentDecision;
    try {
      decision = await this.admission.admit(token, key, command, receivedAt, admission, {
        beforeRequest: async (ctx, requestKey) => {
          const cached = await this.cachedDecision(ctx, requestKey);
          hit = cached !== null;
          return cached;
        },
        stored: (snapshot) => {
          stored.snapshot = snapshot;
        },
      });
    } catch (error) {
      if (hit) throw new ServiceUnavailableException(ADMISSION_UNAVAILABLE_MESSAGE);
      throw error;
    }
    // The admission transaction has committed. Never publish a failed transaction.
    if (key && stored.snapshot) this.cache.write(key, stored.snapshot);
    return this.payments.complete(token, decision);
  }

  private async cachedDecision(ctx: ChargeContext, key: string): Promise<PaymentDecision | null> {
    const snapshot = await this.cache.read(key);
    if (!snapshot) return null;
    const expected = payloadHash({
      invoiceId: ctx.invoice.id,
      method: ctx.command.method,
      outcome: ctx.command.outcome,
    });
    if (snapshot.payloadHash !== expected) {
      return this.auditHit(() => this.admission.reject(ctx, PAYMENT_REJECTION.KEY_MISMATCH));
    }
    if (
      snapshot.resultId &&
      !(await paymentAttemptForInvoice(ctx.tx, snapshot.resultId, ctx.invoice.id))
    ) {
      await this.cache.evict(key);
      return null;
    }
    return this.auditHit(async () => {
      await lockInvoice(ctx.tx, ctx.invoice.id);
      return this.admission.replay(ctx, snapshot);
    });
  }

  private async auditHit(work: () => Promise<PaymentDecision>): Promise<PaymentDecision> {
    try {
      return await work();
    } catch {
      throw new ServiceUnavailableException(ADMISSION_UNAVAILABLE_MESSAGE);
    }
  }
}
