// nexxo-fp: 39814248
import type { EntityManager } from 'typeorm';
import { AuditEntity } from './audit.entity';

type Fields = {
  invoiceId?: string;
  attemptId?: string;
  merchantId?: string;
  reason?: string;
  details?: Record<string, unknown>;
};
export const audit = async (tx: EntityManager, event: string, fields: Fields = {}) => {
  await tx
    .getRepository(AuditEntity)
    .createQueryBuilder()
    .insert()
    .values({
      event,
      invoice_id: fields.invoiceId,
      attempt_id: fields.attemptId,
      merchant_id: fields.merchantId,
      reason: fields.reason,
      details: fields.details ?? {},
    })
    .updateEntity(false)
    .execute();
};
