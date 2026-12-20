// nexxo-fp: 5427e062
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { publicLinkNotFound } from '../merchant/public-token';
import { PaymentAdmissionService } from './payment-admission.service';
import { PaymentRepository } from './payment.repository';
import { PaymentSettlementService } from './payment-settlement.service';
import { ProviderDeliveryService } from './provider-delivery.service';
import type { PaymentAdmission } from './payment-admission-pool';
import type { PaymentCommand, PaymentJob, PaymentOutcome, PaymentView } from './payment.types';
const messages: Record<string, string> = {
  missing_key: 'Idempotency-Key là bắt buộc',
  key_mismatch: 'Idempotency-Key đã được dùng cho yêu cầu khác',
  pending: 'Hóa đơn đang được xử lý',
  paid: 'Hóa đơn đã được thanh toán',
  cancelled: 'Hóa đơn đã bị hủy',
  expired: 'Payment link đã hết hạn',
};

function rejectionError(reason: string): Error {
  const message = messages[reason] ?? 'Không thể thanh toán hóa đơn';
  return reason === 'missing_key'
    ? new BadRequestException(message)
    : new ConflictException(message);
}

@Injectable()
export class PaymentService {
  constructor(
    private readonly admission: PaymentAdmissionService,
    private readonly reads: PaymentRepository,
    private readonly settlement: PaymentSettlementService,
    private readonly delivery: ProviderDeliveryService,
  ) {}
  async charge(
    token: string,
    key: string | undefined,
    command: PaymentCommand,
    receivedAt?: Date,
    admission?: PaymentAdmission,
  ): Promise<PaymentView> {
    const decision = await this.admission.admit(token, key, command, receivedAt, admission);
    if ('rejection' in decision) {
      if (decision.rejection === 'invalid_link') throw publicLinkNotFound();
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
    return this.delivery.handle(job);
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
