// nexxo-fp: 39345be6
import type { INVOICE_STATUS, CURRENCY } from './invoice.constants';

export interface Invoice {
  id: string;
  token: string;
  description: string;
  amount: string;
  currency: (typeof CURRENCY)[keyof typeof CURRENCY];
  status: (typeof INVOICE_STATUS)[keyof typeof INVOICE_STATUS];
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
