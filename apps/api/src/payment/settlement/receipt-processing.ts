// nexxo-fp: d25bd692
import type { EntityManager } from 'typeorm';

import { AUDIT_EVENT } from '../../audit/audit.constants';
import { audit } from '../../audit/audit.repository';

import { RECEIPT_REASON } from '../payment.constants';
import type { SettlementInvoice } from '../payment.repository';
import type { AttemptStatus } from '../payment.types';
import { classifyReceipts, type ReceiptRow } from './receipt-classification.util';
import { noteReconciliation } from '../../reconciliation/reconciliation.repository';
import { markProcessed } from './settlement.repository';

export async function processReceipts(
  tx: EntityManager,
  invoice: SettlementInvoice,
  attempt: { id: string; status: AttemptStatus; transaction_id: string | null },
  receipts: readonly ReceiptRow[],
): Promise<void> {
  for (const { receipt, reason } of classifyReceipts(attempt, receipts)) {
    if (reason === RECEIPT_REASON.LATE_SUCCESS || reason === RECEIPT_REASON.POTENTIAL_DUPLICATE) {
      await noteReconciliation(tx, attempt.id, receipt.transaction_id, reason);
    }
    await markProcessed(tx, receipt.receipt_sequence);
    await audit(tx, AUDIT_EVENT.PROVIDER_RECEIPT, {
      invoiceId: invoice.id,
      attemptId: attempt.id,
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
  }
}
