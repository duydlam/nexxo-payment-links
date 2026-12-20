// nexxo-fp: 381f4161
import { describe, expect, it } from 'vitest';
import {
  classifyReceipts,
  type ReceiptRow,
} from '../../src/payment/settlement/receipt-classification.util';

const receipt = (
  sequence: string,
  transactionId: string,
  outcome: ReceiptRow['outcome'] = 'success',
  processed = false,
): ReceiptRow => ({
  receipt_sequence: sequence,
  transaction_id: transactionId,
  outcome,
  received_at: new Date(`2025-01-01T00:00:0${sequence}Z`),
  processed_at: processed ? new Date('2025-01-01T00:00:10Z') : null,
});

describe('classifyReceipts', () => {
  it('classifies repeated deliveries and keeps the established successful transaction', () => {
    const result = classifyReceipts({ status: 'succeeded', transaction_id: 'txn-a' }, [
      receipt('1', 'txn-a'),
      receipt('2', 'txn-a'),
      receipt('3', 'txn-b'),
    ]);

    expect(result.map(({ reason }) => reason)).toEqual([
      'provider_result',
      'duplicate_receipt',
      'Potential Duplicate Payment',
    ]);
  });

  it('marks a late success after failure while classifying failure receipts normally', () => {
    const result = classifyReceipts({ status: 'failed', transaction_id: null }, [
      receipt('1', 'txn-a', 'fail'),
      receipt('2', 'txn-a'),
    ]);

    expect(result.map(({ reason }) => reason)).toEqual(['provider_result', 'Late Success']);
  });

  it('uses processed receipts to detect a duplicate without classifying them again', () => {
    const result = classifyReceipts({ status: 'pending', transaction_id: null }, [
      receipt('1', 'txn-a', 'success', true),
      receipt('2', 'txn-a'),
    ]);

    expect(result).toEqual([
      { receipt: expect.objectContaining({ receipt_sequence: '2' }), reason: 'duplicate_receipt' },
    ]);
  });
});
