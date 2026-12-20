// nexxo-fp: ed3a68b0
import { RECEIPT_REASON, ATTEMPT_STATUS, PAYMENT_OUTCOME } from '../payment.constants';
import type { AttemptStatus, PaymentOutcome } from '../payment.types';

export interface ReceiptRow {
  receipt_sequence: string;
  transaction_id: string;
  outcome: PaymentOutcome;
  received_at: Date;
  processed_at: Date | null;
}

export type ReceiptReason = (typeof RECEIPT_REASON)[keyof typeof RECEIPT_REASON];

export interface ReceiptClassification {
  receipt: ReceiptRow;
  reason: ReceiptReason;
}

/** Classifies ordered receipts without database or audit side effects. */
export function classifyReceipts(
  attempt: { status: AttemptStatus; transaction_id: string | null },
  receipts: readonly ReceiptRow[],
): ReceiptClassification[] {
  const seen = new Set<string>();
  let successfulTransaction =
    attempt.status === ATTEMPT_STATUS.SUCCEEDED ? attempt.transaction_id : null;
  const decisions: ReceiptClassification[] = [];

  for (const receipt of receipts) {
    const identity = `${receipt.transaction_id}:${receipt.outcome}`;
    if (receipt.processed_at) {
      seen.add(identity);
      if (receipt.outcome === PAYMENT_OUTCOME.SUCCESS && successfulTransaction === null) {
        successfulTransaction = receipt.transaction_id;
      }
      continue;
    }

    let reason: ReceiptReason = RECEIPT_REASON.PROVIDER_RESULT;
    if (seen.has(identity)) {
      reason = RECEIPT_REASON.DUPLICATE;
    } else if (receipt.outcome === PAYMENT_OUTCOME.SUCCESS) {
      if (successfulTransaction !== null && successfulTransaction !== receipt.transaction_id) {
        reason = RECEIPT_REASON.POTENTIAL_DUPLICATE;
      } else if (
        attempt.status === ATTEMPT_STATUS.FAILED ||
        (attempt.transaction_id !== null && attempt.transaction_id !== receipt.transaction_id)
      ) {
        reason = RECEIPT_REASON.LATE_SUCCESS;
      }
      successfulTransaction ??= receipt.transaction_id;
    }
    decisions.push({ receipt, reason });
    seen.add(identity);
  }

  return decisions;
}
