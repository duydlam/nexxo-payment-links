// nexxo-fp: a1923a2f
import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import { PaymentSettlementService } from '../../src/payment/settlement/payment-settlement.service';

describe('PaymentSettlementService', () => {
  it('persists each provider delivery and clears completed recovery eligibility in one transaction', async () => {
    const query = vi.fn();
    const insert = vi.fn().mockReturnThis();
    const execute = vi.fn();
    const builder = {
      insert: vi.fn().mockReturnThis(),
      values: insert,
      updateEntity: vi.fn().mockReturnThis(),
      execute,
    };
    const update = vi.fn();
    const tx = {
      query,
      getRepository: vi.fn(() => ({ createQueryBuilder: () => builder, update })),
    };
    const db = {
      transaction: vi.fn(async (work: (manager: EntityManager) => Promise<void>) =>
        work(tx as unknown as EntityManager),
      ),
    } as unknown as DataSource;
    const service = new PaymentSettlementService(db);

    await service.receive(
      'attempt-1',
      'transaction-1',
      'success',
      new Date('2025-01-01T00:00:00Z'),
    );

    expect(db.transaction).toHaveBeenCalledTimes(1);

    expect(query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'receipt:attempt-1',
    ]);
    expect(query).toHaveBeenCalledBefore(insert);
    expect(insert).toHaveBeenCalledBefore(execute);
    expect(execute).toHaveBeenCalledBefore(update);
    expect(insert).toHaveBeenCalledExactlyOnceWith({
      attempt_id: 'attempt-1',
      transaction_id: 'transaction-1',
      outcome: 'success',
      received_at: new Date('2025-01-01T00:00:00Z'),
    });
    expect(update).toHaveBeenCalledExactlyOnceWith(
      {
        attempt_id: 'attempt-1',
        kind: 'MOCK_PROVIDER_RESULT',
        status: expect.objectContaining({ value: ['DONE', 'RECOVERED'] }),
      },
      { recover_at: null },
    );
  });
});
