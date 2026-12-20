// nexxo-fp: 91493ba6
export interface Reconciliation {
  invoiceId: string;
  attemptId: string;
  transactionId: string;
  amount: string;
  currency: 'VND' | 'USD';
  method: string;
  reason: 'Late Success' | 'Potential Duplicate Payment';
  createdAt: Date;
}
