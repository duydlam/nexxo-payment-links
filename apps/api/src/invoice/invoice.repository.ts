// nexxo-fp: 22edcffb
import { Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { InvoiceEntity } from './invoice.entity';
import type { InvoiceRow } from './invoice.types';

function invoiceRow(entity: InvoiceEntity): InvoiceRow {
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
}
const columns = 'id, token, description, amount, currency, status, expires_at, created_at';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class InvoiceRepository {
  dueForRefresh(manager: EntityManager, merchantId: string): Promise<{ id: string }[]> {
    return manager.query(
      `SELECT i.id FROM invoices i WHERE i.merchant_id=$1 AND (
         (i.status='unpaid' AND i.expires_at<=clock_timestamp()) OR
         (i.status='pending' AND EXISTS (
           SELECT 1 FROM attempts a WHERE a.invoice_id=i.id AND a.status='pending'
             AND (a.timeout_at<=clock_timestamp() OR EXISTS (
               SELECT 1 FROM receipts r WHERE r.attempt_id=a.id AND r.processed_at IS NULL
             ))
         ))
       )`,
      [merchantId],
    );
  }
  async owned(
    manager: EntityManager,
    merchantId: string,
    id: string,
    lock = false,
  ): Promise<InvoiceRow> {
    if (!uuid.test(id)) throw new NotFoundException('Không tìm thấy invoice');
    const repository = manager.getRepository(InvoiceEntity);
    const entity = lock
      ? await repository
          .createQueryBuilder('invoice')
          .setLock('pessimistic_write')
          .where('invoice.id = :id AND invoice.merchantId = :merchantId', { id, merchantId })
          .getOne()
      : await repository.findOneBy({ id, merchantId });
    if (!entity) throw new NotFoundException('Không tìm thấy invoice');
    return invoiceRow(entity);
  }
  async listOwned(manager: EntityManager, merchantId: string): Promise<InvoiceRow[]> {
    const entities = await manager
      .getRepository(InvoiceEntity)
      .find({ where: { merchantId }, order: { createdAt: 'DESC', id: 'DESC' } });
    return entities.map(invoiceRow);
  }
  async create(
    manager: EntityManager,
    values: {
      merchantId: string;
      token: string;
      description: string;
      amount: string;
      currency: string;
      status: string;
      ttlMs: number;
    },
  ) {
    const rows: InvoiceRow[] = await manager.query(
      `INSERT INTO invoices (merchant_id,token,description,amount,currency,status,expires_at) VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp()+($7::bigint * interval '1 millisecond')) RETURNING ${columns}`,
      [
        values.merchantId,
        values.token,
        values.description,
        values.amount,
        values.currency,
        values.status,
        values.ttlMs,
      ],
    );
    return rows[0];
  }
  async updateStatus(manager: EntityManager, id: string, status: string) {
    const rows: InvoiceRow[] = await manager.query(
      `WITH changed AS (UPDATE invoices SET status=$2 WHERE id=$1 RETURNING ${columns}) SELECT * FROM changed`,
      [id, status],
    );
    return rows[0];
  }
  async publicByToken(manager: EntityManager, token: string) {
    return manager.query(
      `SELECT i.id, m.display_name, i.description, i.amount, i.currency, i.status, i.expires_at FROM invoices i JOIN merchants m ON m.id=i.merchant_id WHERE i.token=$1`,
      [token],
    );
  }
}
