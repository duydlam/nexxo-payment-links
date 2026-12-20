// nexxo-fp: 22edcffb
import { Injectable, NotFoundException } from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';

import { MERCHANT_PAGE_SIZE } from '../persistence/merchant-page';
import { MerchantEntity } from '../merchant/entities/merchant.entity';
import { invoiceView } from './invoice.mapper';
import { INVOICE_STATUS, INVOICE_ERROR } from './invoice.constants';
import { InvoiceEntity } from './invoice.entity';
import type { Invoice } from './invoice.types';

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
  readonly pageIds = (manager: EntityManager, merchantId: string, after?: string) => {
    const query = manager
      .getRepository(InvoiceEntity)
      .createQueryBuilder('i')
      .select('i.id', 'id')
      .where('i.merchantId = :merchantId', { merchantId });
    if (after)
      query.andWhere(
        '(i.createdAt,i.id) < (SELECT created_at,id FROM invoices WHERE merchant_id=:merchantId AND id=:after)',
        { after },
      );
    return query
      .orderBy('i.createdAt', 'DESC')
      .addOrderBy('i.id', 'DESC')
      .limit(MERCHANT_PAGE_SIZE + 1)
      .getRawMany<{ id: string }>();
  };

  readonly dueForRefresh = (
    manager: EntityManager,
    merchantId: string,
    ids: string[],
  ): Promise<{ id: string }[]> => {
    return manager
      .getRepository(InvoiceEntity)
      .createQueryBuilder('i')
      .select('i.id', 'id')
      .where('i.merchantId = :merchantId', { merchantId })
      .andWhere('i.id IN (:...ids)', { ids })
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
    if (!uuid.test(id)) throw new NotFoundException(INVOICE_ERROR.NOT_FOUND);
    return { id, merchantId };
  };

  readonly assertOwned = async (
    manager: EntityManager,
    merchantId: string,
    id: string,
  ): Promise<void> => {
    if (!(await manager.getRepository(InvoiceEntity).existsBy(this.ownerScope(id, merchantId))))
      throw new NotFoundException(INVOICE_ERROR.NOT_FOUND);
  };

  readonly owned = async (
    manager: EntityManager,
    merchantId: string,
    id: string,
    lock = false,
  ): Promise<Invoice> => {
    const entity = await manager.getRepository(InvoiceEntity).findOne({
      select: invoiceFields,
      where: this.ownerScope(id, merchantId),
      lock: lock ? { mode: 'pessimistic_write' } : undefined,
    });
    if (!entity) throw new NotFoundException(INVOICE_ERROR.NOT_FOUND);
    return invoiceView(entity);
  };

  readonly listOwned = async (
    manager: EntityManager,
    merchantId: string,
    ids: string[],
  ): Promise<Invoice[]> => {
    const entities = await manager.getRepository(InvoiceEntity).find({
      select: invoiceFields,
      where: { merchantId, id: In(ids) },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return entities.map(invoiceView);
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

  readonly publicId = async (
    manager: EntityManager,
    token: string,
  ): Promise<string | undefined> => {
    const row = await manager
      .getRepository(InvoiceEntity)
      .findOne({ where: { token }, select: { id: true } });
    return row?.id;
  };

  readonly publicStatus = async (
    manager: EntityManager,
    token: string,
    id: string,
  ): Promise<Invoice['status'] | undefined> => {
    const row = await manager
      .getRepository(InvoiceEntity)
      .createQueryBuilder('i')
      .select('i.status', 'status')
      .where('i.id = :id AND i.token = :token', { id, token })
      .getRawOne<{ status: Invoice['status'] }>();
    return row?.status;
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

export const setInvoiceStatus = async (
  tx: EntityManager,
  invoiceId: string,
  status: Invoice['status'],
) => {
  await tx.getRepository(InvoiceEntity).update(invoiceId, { status });
};
