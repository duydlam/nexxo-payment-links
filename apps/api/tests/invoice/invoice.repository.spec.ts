// nexxo-fp: bd6814d3
import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { InvoiceRepository } from '../../src/invoice/invoice.repository';

describe('InvoiceRepository', () => {
  it('scopes invoice lookup by both merchant and invoice id', async () => {
    const findOne = vi.fn().mockResolvedValue(null);
    const manager = { getRepository: () => ({ findOne }) } as unknown as EntityManager;
    await expect(
      new InvoiceRepository().owned(manager, 'merchant-a', '00000000-0000-0000-0000-000000000001'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: '00000000-0000-0000-0000-000000000001',
          merchantId: 'merchant-a',
        },
        select: expect.objectContaining({ id: true, token: true }),
      }),
    );
  });
});
