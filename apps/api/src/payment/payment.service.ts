// nexxo-fp: 5427e062
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

import { publicLinkNotFound } from '../invoice/public-token.util';

import {
  PaymentAdmissionService,
  type PaymentDecision,
} from './admission/payment-admission.service';
import type { PaymentAdmission } from './admission/payment-admission.transaction';
import { PaymentSettlementService } from './settlement/payment-settlement.service';
import { PAYMENT_REJECTION, PAYMENT_REJECTION_MESSAGES } from './payment.constants';
import { PaymentRepository } from './payment.repository';
import type { PaymentCommand, PaymentJob, PaymentOutcome, PaymentView } from './payment.types';
import { PaymentJobStrategyFactory } from './strategy/payment-job-strategy.factory';

function rejectionError(reason: string): Error {
  const message = PAYMENT_REJECTION_MESSAGES[reason] ?? 'Không thể thanh toán hóa đơn';
  return reason === PAYMENT_REJECTION.MISSING_KEY
    ? new BadRequestException(message)
    : new ConflictException(message);
}

@Injectable()
export class PaymentService {
  constructor(
    private readonly admission: PaymentAdmissionService,
    private readonly reads: PaymentRepository,
    private readonly settlement: PaymentSettlementService,
    private readonly strategies: PaymentJobStrategyFactory,
  ) {}
  async charge(
    token: string,
    key: string | undefined,
    command: PaymentCommand,
    receivedAt?: Date,
    admission?: PaymentAdmission,
  ): Promise<PaymentView> {
    const decision = await this.admission.admit(token, key, command, receivedAt, admission);
    return this.complete(token, decision);
  }

  async complete(token: string, decision: PaymentDecision): Promise<PaymentView> {
    if ('rejection' in decision) {
      if (decision.rejection === PAYMENT_REJECTION.INVALID_LINK) throw publicLinkNotFound();
      if (decision.rejection !== PAYMENT_REJECTION.KEY_MISMATCH)
        await this.refresh(await this.reads.invoiceId(token));
      throw rejectionError(decision.rejection);
    }
    if (decision.initial) return decision.initial;
    return this.currentView(await this.reads.findAttempt({ id: decision.attemptId }));
  }
  async readAttempt(token: string, reference: string) {
    const invoice_id = await this.reads.invoiceId(token);
    return this.currentView(await this.reads.findAttempt({ invoice_id, reference }));
  }
  private async currentView(attempt: { id: string; invoice_id: string }) {
    await this.refresh(attempt.invoice_id);
    return this.reads.view(attempt.id);
  }
  handle(job: PaymentJob) {
    return this.strategies.getStrategy(job.kind).execute(job);
  }
  /** Refreshes an authorized invoice without calling the provider. */
  async refresh(invoiceId: string, source: 'api' | 'sweep' = 'api'): Promise<void> {
    return this.settlement.refresh(invoiceId, source);
  }

  /** Stores one actual provider delivery, including repetitions. */
  async receive(
    attemptId: string,
    transactionId: string,
    outcome: PaymentOutcome,
    receivedAt: Date,
  ): Promise<void> {
    return this.settlement.receive(attemptId, transactionId, outcome, receivedAt);
  }

  /** Applies a stored receipt after a scheduled recovery has been admitted. */
  async recover(attemptId: string, claimId?: string): Promise<void> {
    return this.settlement.recover(attemptId, claimId);
  }
}
