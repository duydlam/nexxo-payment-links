// nexxo-fp: f874db4f

import { formatDate, type InvoiceStatus, type PublicInvoice } from './api';
import { formatAmount } from './money';
import { StatusChip } from './ui';

export function CheckoutSummary({
  invoice,
  expired,
}: {
  invoice: PublicInvoice;
  expired: boolean;
}) {
  return (
    <section className="checkout-summary">
      <div className="summary-pattern" aria-hidden="true" />
      <div className="summary-content">
        <div className="story-kicker">
          <span className="kicker-line" /> PAYMENT LINK
        </div>
        <p className="summary-caption">Số tiền thanh toán</p>
        <h1 className="checkout-amount">{formatAmount(invoice.amount, invoice.currency)}</h1>
        <div className="summary-divider" />
        <dl className="summary-list">
          <div>
            <dt>Merchant</dt>
            <dd>{invoice.merchantName}</dd>
          </div>
          <div>
            <dt>Mô tả khoản thu</dt>
            <dd>{invoice.description}</dd>
          </div>
          <div>
            <dt>Loại tiền</dt>
            <dd>{invoice.currency}</dd>
          </div>
          <div>
            <dt>Hạn thanh toán</dt>
            <dd>{formatDate(invoice.expiresAt)}</dd>
          </div>
          <div>
            <dt>Trạng thái</dt>
            <dd>
              <StatusChip status={(expired ? 'expired' : invoice.status) as InvoiceStatus} />
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
