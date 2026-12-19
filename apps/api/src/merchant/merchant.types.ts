// nexxo-fp: 32fd54ac
export interface Invoice {
  id: string;
  token: string;
  description: string;
  amount: string;
  currency: 'VND' | 'USD';
  status: 'unpaid' | 'pending' | 'paid' | 'expired' | 'cancelled';
  expiresAt: Date;
  createdAt: Date;
}

export interface InvoiceRow {
  id: string;
  token: string;
  description: string;
  amount: string;
  currency: Invoice['currency'];
  status: Invoice['status'];
  expires_at: Date;
  created_at: Date;
}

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

export interface Reconciliation {
  invoiceId: string;
  attemptId: string;
  transactionId: string;
  amount: string;
  currency: Invoice['currency'];
  method: string;
  reason: 'Late Success' | 'Potential Duplicate Payment';
  createdAt: Date;
}
