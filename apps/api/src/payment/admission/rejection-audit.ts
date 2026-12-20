// nexxo-fp: 8115e0a8
import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { isPublicToken } from '../../invoice/public-token.util';

const logger = new Logger('PaymentAdmission');

// An intake rejection precedes the business transaction. Never store the request itself.
export async function auditRejectedCharge(
  db: DataSource,
  token: string | undefined,
  reason: 'body_timeout' | 'admission_unavailable' | 'invalid_payload',
) {
  try {
    // One round trip on the regular pool, even when every intake slot is busy.
    await db.query(
      `INSERT INTO audit_events(event, invoice_id, merchant_id, reason, details)
       SELECT 'PAYMENT_REJECTED', i.id, i.merchant_id, $2,
              jsonb_strip_nulls(jsonb_build_object('actor','payer','amount',i.amount::text,'currency',i.currency))
       FROM (VALUES ($1::text)) AS input(token)
       LEFT JOIN invoices i ON i.token=input.token`,
      [token && isPublicToken(token) ? token : null, reason],
    );
  } catch {
    // A database outage must not mask the original HTTP response or leak request data.
    logger.error('Could not record charge rejection: ' + reason);
  }
}
