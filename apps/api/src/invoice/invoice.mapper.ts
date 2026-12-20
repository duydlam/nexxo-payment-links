// nexxo-fp: de5bd041
import type { Invoice } from './invoice.types';

export function invoiceView(row: Invoice): Invoice {
  return {
    id: row.id,
    token: row.token,
    description: row.description,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}
