// nexxo-fp: a1923a2f
import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import { PaymentSettlementService } from '../../src/payment/settlement/payment-settlement.service';

describe('PaymentSettlementService', () => {
  it('persists each provider delivery and clears completed recovery eligibility in one transaction', async () => {
    const statements: Array<{ sql: string; parameters?: unknown[] }> = [];
    const tx = {
      query: vi.fn(async (sql: string, parameters?: unknown[]) => {
        statements.push({ sql, parameters });
        return [];
      }),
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
    expect(statements.map(({ sql }) => sql.trim().split(/\s+/).slice(0, 3).join(' '))).toEqual([
      'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      'INSERT INTO receipts',
      'UPDATE outbox SET',
    ]);
    expect(statements[0].parameters).toEqual(['receipt:attempt-1']);
    expect(statements[1].parameters).toEqual([
      'attempt-1',
      'transaction-1',
      'success',
      new Date('2025-01-01T00:00:00Z'),
    ]);
    expect(statements[2].parameters).toEqual(['attempt-1']);
  });
});
