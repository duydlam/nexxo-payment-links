// nexxo-fp: 369a4fb9

import { idempotency, merchantApi, type Invoice, type InvoiceInput, type Session } from './api';

export function createInvoiceRequest(input: InvoiceInput, key: string, session: Session) {
  return merchantApi.post<Invoice>('/invoices', input, {
    headers: {
      ...idempotency(key).headers,
      Authorization: `Bearer ${session.accessToken}`,
    },
  });
}

export function cancelInvoiceRequest(invoiceId: string) {
  return merchantApi.post(`/invoices/${encodeURIComponent(invoiceId)}/cancel`);
}
