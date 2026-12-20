// nexxo-fp: 9236dd16
import type { EntityManager } from 'typeorm';

import { isPublicToken } from '../../invoice/public-token.util';

import type { InvoiceStatus } from '../payment.types';

export interface AdmittedInvoice {
  id: string;
  status: InvoiceStatus;
  merchant_id: string;
  amount: string;
  currency: string;
  admitted_at: Date;
}

// An early reservation only protects invoices still eligible at HTTP arrival.
// After parsing, direct calls and replays must also see terminal invoices.
export const lockForCharge = async (
  tx: EntityManager,
  token: string,
  reserveAt?: Date,
): Promise<AdmittedInvoice | undefined> => {
  if (!isPublicToken(token)) return undefined;
  const [invoice] = await tx.query(
    `SELECT id,status,merchant_id,amount,currency,coalesce($2::timestamptz,clock_timestamp()) AS admitted_at,
            pg_advisory_xact_lock_shared(hashtextextended('intake:' || id::text, 0))
     FROM invoices WHERE token=$1
       AND ($2::timestamptz IS NULL OR (status IN ('unpaid','pending') AND expires_at > $2))`,
    [token, reserveAt ?? null],
  );
  return invoice;
};
