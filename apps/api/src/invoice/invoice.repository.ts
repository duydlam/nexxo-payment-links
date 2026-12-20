// nexxo-fp: 22edcffb
import { Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { MerchantEntity } from '../merchant/entities/merchant.entity';
import { INVOICE_STATUS } from './invoice.constants';
import { InvoiceEntity } from './invoice.entity';
import type { InvoiceRow } from './invoice.types';

const invoiceRow = (entity: InvoiceEntity): InvoiceRow => {
  return {
    id: entity.id,
    token: entity.token,
    description: entity.description,
    amount: entity.amount,
    currency: entity.currency,
    status: entity.status,
    expires_at: entity.expiresAt,
    created_at: entity.createdAt,
  };
};

const invoiceFields = {
  id: true,
  token: true,
  description: true,
  amount: true,
  currency: true,
  status: true,
  expiresAt: true,
  createdAt: true,
} as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class InvoiceRepository {
  readonly dueForRefresh = (
    manager: EntityManager,
    merchantId: string,
  ): Promise<{ id: string }[]> => {
    return manager
      .getRepository(InvoiceEntity)
      .createQueryBuilder('i')
      .select('i.id', 'id')
      .where('i.merchantId = :merchantId', { merchantId })
      .andWhere(
        `((i.status = :unpaid AND i.expiresAt <= clock_timestamp()) OR
          (i.status = :pending AND EXISTS (
            SELECT 1 FROM attempts a WHERE a.invoice_id = i.id AND a.status = :pending
              AND (a.timeout_at <= clock_timestamp() OR EXISTS (
                SELECT 1 FROM receipts r WHERE r.attempt_id = a.id AND r.processed_at IS NULL
              ))
          )))`,
        { unpaid: INVOICE_STATUS.UNPAID, pending: INVOICE_STATUS.PENDING },
      )
      .getRawMany<{ id: string }>();
  };

  private readonly ownerScope = (id: string, merchantId: string) => {
    if (!uuid.test(id)) throw new NotFoundException('Không tìm thấy invoice');
    return { id, merchantId };
  };

  readonly assertOwned = async (
    manager: EntityManager,
    merchantId: string,
    id: string,
  ): Promise<void> => {
    if (!(await manager.getRepository(InvoiceEntity).existsBy(this.ownerScope(id, merchantId))))
      throw new NotFoundException('Không tìm thấy invoice');
  };

  readonly owned = async (
    manager: EntityManager,
    merchantId: string,
    id: string,
    lock = false,
  ): Promise<InvoiceRow> => {
    const entity = await manager.getRepository(InvoiceEntity).findOne({
      select: invoiceFields,
      where: this.ownerScope(id, merchantId),
      lock: lock ? { mode: 'pessimistic_write' } : undefined,
    });
    if (!entity) throw new NotFoundException('Không tìm thấy invoice');
    return invoiceRow(entity);
  };

  readonly listOwned = async (
    manager: EntityManager,
    merchantId: string,
  ): Promise<InvoiceRow[]> => {
    const entities = await manager.getRepository(InvoiceEntity).find({
      select: invoiceFields,
      where: { merchantId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return entities.map(invoiceRow);
  };

  readonly create = async (
    manager: EntityManager,
    values: {
      merchantId: string;
      token: string;
      description: string;
      amount: string;
      currency: InvoiceEntity['currency'];
      status: InvoiceEntity['status'];
      ttlMs: number;
    },
  ): Promise<{ id: string }> => {
    const { ttlMs, ...invoice } = values;
    const result = await manager
      .getRepository(InvoiceEntity)
      .createQueryBuilder()
      .insert()
      .values({
        ...invoice,
        expiresAt: () => "clock_timestamp()+(:ttlMs::bigint * interval '1 millisecond')",
      })
      .setParameter('ttlMs', ttlMs)
      .updateEntity(false)
      .returning(['id'])
      .execute();
    return result.raw[0];
  };

  readonly updateStatus = async (
    manager: EntityManager,
    id: string,
    status: InvoiceEntity['status'],
  ): Promise<void> => {
    await manager.getRepository(InvoiceEntity).update(id, { status });
  };

  readonly publicId = async (
    manager: EntityManager,
    token: string,
  ): Promise<string | undefined> => {
    const row = await manager
      .getRepository(InvoiceEntity)
      .findOne({ where: { token }, select: { id: true } });
    return row?.id;
  };

  readonly publicByToken = (manager: EntityManager, token: string) => {
    return manager
      .getRepository(InvoiceEntity)
      .createQueryBuilder('i')
      .innerJoin(MerchantEntity, 'm', 'm.id=i.merchantId')
      .select('m.displayName', 'merchantName')
      .addSelect('i.description', 'description')
      .addSelect('i.amount', 'amount')
      .addSelect('i.currency', 'currency')
      .addSelect('i.status', 'status')
      .addSelect('i.expiresAt', 'expiresAt')
      .where('i.token = :token', { token })
      .getRawOne<
        Pick<InvoiceEntity, 'description' | 'amount' | 'currency' | 'status' | 'expiresAt'> & {
          merchantName: string;
        }
      >();
  };
}
