// nexxo-fp: 1675c8a3
import { INVOICE_STATUS } from '../../invoice/invoice.constants';

import { ATTEMPT_STATUS, PAYMENT_OUTCOME } from '../payment.constants';
import type { AttemptStatus, InvoiceStatus, PaymentOutcome } from '../payment.types';

export interface SettlementTransition {
  attemptStatus: AttemptStatus;
  invoiceStatus: InvoiceStatus;
  reason: 'provider_result' | 'timeout';
  transactionId: string | null;
  receivedAt?: Date;
}

export function decideSettlement(input: {
  attemptStatus: AttemptStatus;
  invoiceStatus: InvoiceStatus;
  timeoutAt: Date;
  expiresAt: Date;
  now: Date;
  receipt?: { outcome: PaymentOutcome; transaction_id: string; received_at: Date };
}): SettlementTransition | undefined {
  const timely = input.receipt && input.receipt.received_at.getTime() < input.timeoutAt.getTime();
  if (!timely && input.now < input.timeoutAt && !input.receipt) return;
  if (
    input.attemptStatus !== ATTEMPT_STATUS.PENDING ||
    input.invoiceStatus !== INVOICE_STATUS.PENDING
  ) {
    return;
  }

  const attemptStatus =
    timely && input.receipt?.outcome === PAYMENT_OUTCOME.SUCCESS
      ? ATTEMPT_STATUS.SUCCEEDED
      : ATTEMPT_STATUS.FAILED;
  return {
    attemptStatus,
    invoiceStatus:
      attemptStatus === ATTEMPT_STATUS.SUCCEEDED
        ? INVOICE_STATUS.PAID
        : input.now >= input.expiresAt
          ? INVOICE_STATUS.EXPIRED
          : INVOICE_STATUS.UNPAID,
    reason: timely ? 'provider_result' : 'timeout',
    transactionId: timely ? (input.receipt?.transaction_id ?? null) : null,
    ...(timely ? { receivedAt: input.receipt?.received_at } : {}),
  };
}
