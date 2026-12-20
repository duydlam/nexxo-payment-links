// nexxo-fp: 285c3810
import type { INVOICE_STATUS } from '../invoice/invoice.constants';

import type { ATTEMPT_STATUS, PAYMENT_METHOD, PAYMENT_OUTCOME } from './payment.constants';

import type { OUTBOX_KIND } from '../outbox/outbox.constants';
export type PaymentJobKind = ValueOf<typeof OUTBOX_KIND>;

type ValueOf<T> = T[keyof T];
export type PaymentMethod = ValueOf<typeof PAYMENT_METHOD>;
export type PaymentOutcome = ValueOf<typeof PAYMENT_OUTCOME>;
export type AttemptStatus = ValueOf<typeof ATTEMPT_STATUS>;
export type InvoiceStatus = ValueOf<typeof INVOICE_STATUS>;

export interface PaymentCommand {
  method: PaymentMethod;
  outcome: PaymentOutcome;
}

export interface PaymentJob {
  id: string;
  attempt_id: string;
  kind: PaymentJobKind;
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
