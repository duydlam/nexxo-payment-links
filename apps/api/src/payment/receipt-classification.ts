// nexxo-fp: 8af7bc71
import type { EntityManager } from 'typeorm';
import { audit } from '../shared';
import type { InvoiceRow } from './payment.repository';
import type { AttemptStatus, PaymentOutcome } from './payment.types';
export interface ReceiptRow {
  receipt_sequence: string;
  transaction_id: string;
  outcome: PaymentOutcome;
  received_at: Date;
  processed_at: Date | null;
}

// Receipts are already ordered by received_at and receipt_sequence under the attempt lock.
export async function recordReceipts(
  tx: EntityManager,
  invoice: InvoiceRow,
  attempt: { id: string; status: AttemptStatus; transaction_id: string | null },
  receipts: ReceiptRow[],
) {
  const attemptId = attempt.id;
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
}
