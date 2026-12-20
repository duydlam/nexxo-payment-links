// nexxo-fp: 39814248
import type { EntityManager } from 'typeorm';
type Fields = {
  invoiceId?: string;
  attemptId?: string;
  merchantId?: string;
  reason?: string;
  details?: Record<string, unknown>;
};
export async function audit(tx: EntityManager, event: string, fields: Fields = {}) {
  await tx.query(
    `INSERT INTO audit_events(event,invoice_id,attempt_id,merchant_id,reason,details)
 VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      event,
      fields.invoiceId,
      fields.attemptId,
      fields.merchantId,
      fields.reason,
      fields.details ?? {},
    ],
  );
}
