// nexxo-fp: c6436e28
import { describe, expect, it } from 'vitest';
import { decideSettlement } from '../../src/payment/settlement/settlement-decision.util';

const timeoutAt = new Date('2025-01-01T00:00:10Z');
const expiresAt = new Date('2025-01-02T00:00:00Z');

describe('decideSettlement', () => {
  it('waits until timeout when no receipt has arrived', () => {
    expect(
      decideSettlement({
        attemptStatus: 'pending',
        invoiceStatus: 'pending',
        timeoutAt,
        expiresAt,
        now: new Date('2025-01-01T00:00:09Z'),
      }),
    ).toBeUndefined();
  });

  it('settles a timely success and keeps its transaction identity', () => {
    const receivedAt = new Date('2025-01-01T00:00:05Z');
    expect(
      decideSettlement({
        attemptStatus: 'pending',
        invoiceStatus: 'pending',
        timeoutAt,
        expiresAt,
        now: new Date('2025-01-01T00:00:11Z'),
        receipt: { outcome: 'success', transaction_id: 'txn-a', received_at: receivedAt },
      }),
    ).toEqual({
      attemptStatus: 'succeeded',
      invoiceStatus: 'paid',
      reason: 'provider_result',
      transactionId: 'txn-a',
      receivedAt,
    });
  });

  it('fails at timeout and expires the link when its expiry passed', () => {
    expect(
      decideSettlement({
        attemptStatus: 'pending',
        invoiceStatus: 'pending',
        timeoutAt,
        expiresAt,
        now: new Date('2025-01-03T00:00:00Z'),
      }),
    ).toMatchObject({
      attemptStatus: 'failed',
      invoiceStatus: 'expired',
      reason: 'timeout',
      transactionId: null,
    });
  });
});
