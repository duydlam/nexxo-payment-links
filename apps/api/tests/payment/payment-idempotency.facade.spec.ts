// nexxo-fp: 8a5691b1
import { ServiceUnavailableException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { payloadHash } from '../../src/cache/idempotency.util';
import type {
  ChargeContext,
  PaymentAdmissionService,
  PaymentDecision,
  PaymentDecisionHooks,
  StoredPaymentDecision,
} from '../../src/payment/admission/payment-admission.service';
import type { PaymentCacheService } from '../../src/payment/cache/payment-cache.service';
import { PaymentIdempotencyFacade } from '../../src/payment/facades/payment-idempotency.facade';
import { lockInvoice, paymentAttemptForInvoice } from '../../src/payment/payment.repository';
import type { PaymentService } from '../../src/payment/payment.service';

vi.mock('../../src/payment/payment.repository', async (original) => ({
  ...(await original<typeof import('../../src/payment/payment.repository')>()),
  lockInvoice: vi.fn(),
  paymentAttemptForInvoice: vi.fn(),
}));

const command = { method: 'card', outcome: 'success' } as const;
const receivedAt = new Date('2025-01-01T00:00:00Z');
const context = {
  tx: {},
  invoice: { id: 'invoice' },
  command,
  admittedAt: receivedAt,
} as ChargeContext;
const snapshot: StoredPaymentDecision = {
  payloadHash: payloadHash({ invoiceId: 'invoice', ...command }),
  resultId: 'attempt',
  rejection: null,
};

describe('payment idempotency facade', () => {
  let fallback: PaymentDecision;
  let stored: StoredPaymentDecision | undefined;
  let commitError: Error | undefined;
  const events: string[] = [];
  const cache = {
    read: vi.fn<PaymentCacheService['read']>(),
    write: vi.fn<PaymentCacheService['write']>(),
    evict: vi.fn<PaymentCacheService['evict']>(),
  };
  const admission = {
    admit: vi.fn(
      async (
        _token: string,
        key: string | undefined,
        _command: typeof command,
        _receivedAt: Date | undefined,
        _admission: unknown,
        hooks: PaymentDecisionHooks,
      ) => {
        if (key) {
          const cached = await hooks.beforeRequest(context, key);
          if (cached) {
            if (commitError) throw commitError;
            return cached;
          }
        }
        events.push('database');
        if (stored) hooks.stored(stored);
        if (commitError) throw commitError;
        events.push('commit');
        return fallback;
      },
    ),
    replay: vi.fn(
      async (_ctx: ChargeContext, value: StoredPaymentDecision): Promise<PaymentDecision> => {
        if (value.rejection) return { rejection: value.rejection };
        if (!value.resultId) throw new Error('Missing attempt');
        return { attemptId: value.resultId };
      },
    ),
    reject: vi.fn(async (_ctx: ChargeContext, reason: string): Promise<PaymentDecision> => ({
      rejection: reason,
    })),
  };
  const payments = {
    complete: vi.fn(async () => ({ reference: 'reference' })),
  };
  let facade: PaymentIdempotencyFacade;

  beforeEach(() => {
    vi.clearAllMocks();
    events.length = 0;
    fallback = { attemptId: 'attempt' };
    stored = undefined;
    commitError = undefined;
    cache.read.mockResolvedValue(null);
    cache.evict.mockResolvedValue(undefined);
    cache.write.mockImplementation(() => {
      events.push('write');
    });
    vi.mocked(paymentAttemptForInvoice).mockResolvedValue(true);
    vi.mocked(lockInvoice).mockResolvedValue(undefined);
    facade = new PaymentIdempotencyFacade(
      admission as unknown as PaymentAdmissionService,
      payments as unknown as PaymentService,
      cache as unknown as PaymentCacheService,
    );
  });

  it('replays a matching accepted snapshot after checking its invoice and locking it', async () => {
    cache.read.mockResolvedValue(snapshot);
    await facade.charge('token', 'key', command, receivedAt);
    expect(paymentAttemptForInvoice).toHaveBeenCalledWith(context.tx, 'attempt', 'invoice');
    expect(lockInvoice).toHaveBeenCalledWith(context.tx, 'invoice');
    expect(admission.replay).toHaveBeenCalledWith(context, snapshot);
    expect(admission.admit).toHaveBeenCalledWith(
      'token',
      'key',
      command,
      receivedAt,
      undefined,
      expect.any(Object),
    );
    expect(events).toEqual([]);
    expect(cache.write).not.toHaveBeenCalled();
  });

  it('replays a committed rejection and rejects a mismatched payload without writing', async () => {
    const rejection = { ...snapshot, resultId: null, rejection: 'pending' };
    cache.read.mockResolvedValueOnce(rejection).mockResolvedValueOnce({
      ...snapshot,
      payloadHash: 'different',
    });
    await facade.charge('token', 'key', command);
    expect(admission.replay).toHaveBeenCalledWith(context, rejection);
    await facade.charge('token', 'key', command);
    expect(admission.reject).toHaveBeenCalledWith(context, 'key_mismatch');
    expect(cache.write).not.toHaveBeenCalled();
    expect(paymentAttemptForInvoice).not.toHaveBeenCalled();
  });

  it('evicts an invalid target and publishes the original database snapshot after commit', async () => {
    cache.read.mockResolvedValue(snapshot);
    vi.mocked(paymentAttemptForInvoice).mockResolvedValue(false);
    stored = { ...snapshot, resultId: 'correct' };
    fallback = { attemptId: 'correct' };
    await facade.charge('token', 'key', command);
    expect(cache.evict).toHaveBeenCalledWith('key');
    expect(cache.write).toHaveBeenCalledWith('key', stored);
    expect(events).toEqual(['database', 'commit', 'write']);
  });

  it('returns a failed attempt after timeout while preserving the accepted snapshot', async () => {
    cache.read.mockResolvedValue(snapshot);
    const failed = { reference: 'reference', status: 'failed', invoice: { status: 'unpaid' } };
    payments.complete.mockResolvedValueOnce(failed);
    expect(await facade.charge('token', 'key', command)).toEqual(failed);
    expect(payments.complete).toHaveBeenCalledWith('token', { attemptId: snapshot.resultId });
    expect(cache.write).not.toHaveBeenCalled();
    expect(cache.evict).not.toHaveBeenCalled();
  });
  it('publishes a durable rejection only after commit', async () => {
    stored = { ...snapshot, resultId: null, rejection: 'paid' };
    fallback = { rejection: 'paid' };
    await facade.charge('token', 'key', command);
    expect(cache.write).toHaveBeenCalledWith('key', stored);
    expect(events).toEqual(['database', 'commit', 'write']);
  });
  it('never publishes after a failed transaction', async () => {
    stored = snapshot;
    commitError = new Error('rollback');
    await expect(facade.charge('token', 'key', command)).rejects.toThrow('rollback');
    expect(cache.write).not.toHaveBeenCalled();
    expect(payments.complete).not.toHaveBeenCalled();
  });

  it('fails closed when a hit cannot be audited or committed', async () => {
    cache.read.mockResolvedValue(snapshot);
    admission.replay.mockRejectedValueOnce(new Error('audit failed'));
    await expect(facade.charge('token', 'key', command)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    commitError = new Error('commit failed');
    await expect(facade.charge('token', 'key', command)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(payments.complete).not.toHaveBeenCalled();
    expect(cache.write).not.toHaveBeenCalled();
  });
});
