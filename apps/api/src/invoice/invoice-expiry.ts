// nexxo-fp: e7c1aed6
import type { EntityManager } from 'typeorm';
import { AUDIT_EVENT } from '../audit/audit.constants';
import { audit } from '../audit/audit.repository';
import { ADMISSION_REGISTRATION_MS } from '../payment/payment.constants';
import { INVOICE_STATUS } from './invoice.constants';
import { setInvoiceStatus } from './invoice.repository';

// Callers hold the intake and invoice locks. Release both before waiting for admission.
export const expiryDecision = (expiresAt: Date, now: Date, waited: boolean) => {
  const elapsed = now.getTime() - expiresAt.getTime();
  const expired = elapsed >= 0;
  return {
    expired,
    wait: expired && !waited ? Math.max(0, ADMISSION_REGISTRATION_MS - elapsed) : 0,
  };
};

export const expireInvoice = async (
  tx: EntityManager,
  merchantId: string,
  invoice: { id: string; amount: string; currency: string },
  actor: 'api' | 'sweep' | 'system',
) => {
  await setInvoiceStatus(tx, invoice.id, INVOICE_STATUS.EXPIRED);
  await audit(tx, AUDIT_EVENT.INVOICE_EXPIRED, {
    invoiceId: invoice.id,
    merchantId,
    reason: 'link_expired',
    details: {
      actor,
      before: INVOICE_STATUS.UNPAID,
      after: INVOICE_STATUS.EXPIRED,
      amount: invoice.amount,
      currency: invoice.currency,
    },
  });
};
