// nexxo-fp: de5bd041
import type { Invoice, InvoiceRow } from './invoice.types';

export function invoiceView(row: InvoiceRow): Invoice {
  return {
    id: row.id,
    token: row.token,
    description: row.description,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}
