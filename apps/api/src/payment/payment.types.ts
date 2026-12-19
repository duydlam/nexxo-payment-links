// nexxo-fp: 285c3810
export type PaymentMethod = 'card' | 'bank' | 'qr' | 'wallet';
export type PaymentOutcome = 'success' | 'fail';
export type AttemptStatus = 'pending' | 'failed' | 'succeeded';
export type InvoiceStatus = 'unpaid' | 'pending' | 'paid' | 'cancelled' | 'expired';

export interface PaymentCommand {
  method: PaymentMethod;
  outcome: PaymentOutcome;
}

export interface PaymentJob {
  id: string;
  attempt_id: string;
  kind: string;
  claim_id: string;
}

export interface PaymentView {
  reference: string;
  status: AttemptStatus;
  invoice: {
    merchantName: string;
    description: string;
    amount: string;
    currency: string;
    status: InvoiceStatus;
    expiresAt: string;
  };
}
