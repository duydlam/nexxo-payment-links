// nexxo-fp: 9d7e12fd
import { expect, it, vi } from 'vitest';
import { InvoiceCancellationService } from '../src/invoice/invoice-cancellation.service';
import { InvoiceRepository } from '../src/invoice/invoice.repository';
import { InvoiceService } from '../src/invoice/invoice.service';
import { MockProviderService } from '../src/payment/provider/mock-provider.service';
import { integration, testDb, testPayments } from './testing';

integration('merchant list refresh', () => {
  it('locks only invoices with work due, including a stored result before timeout', async () => {
    const db = await testDb();
    try {
      const payments = testPayments(db, new MockProviderService(db));
      const repository = new InvoiceRepository();
      const merchant = new InvoiceService(
        db,
        payments,
        repository,
        new InvoiceCancellationService(db, payments, repository),
      );
      const [{ id }] = await db.query(
        "INSERT INTO merchants(email,display_name,password_hash) VALUES('list@example.test','List','unused') RETURNING id",
      );
      const create = (description: string) =>
        merchant.create(id, description, {
          amount: '500',
          currency: 'VND',
          description,
        });
      const [waiting, ready, expired] = await Promise.all(
        ['Waiting', 'Ready', 'Expired'].map(create),
      );
      for (const invoice of [waiting, ready]) {
        await payments.charge(invoice.token, invoice.id, { method: 'card', outcome: 'success' });
      }
      const [attempt] = await db.query('SELECT id FROM attempts WHERE invoice_id=$1', [ready.id]);
      await payments.receive(attempt.id, 'demo-result', 'success', new Date());
      await db.query('UPDATE invoices SET expires_at=now() WHERE id=$1', [expired.id]);
      const refresh = vi.spyOn(payments, 'refresh');
      const list = await merchant.list(id);
      expect(refresh).toHaveBeenCalledTimes(2);
      expect(Object.fromEntries(list.map((row) => [row.description, row.status]))).toEqual({
        Waiting: 'pending',
        Ready: 'paid',
        Expired: 'expired',
      });
      refresh.mockClear();
      await merchant.list(id);
      expect(refresh).not.toHaveBeenCalled();
      await db.query('UPDATE attempts SET timeout_at=now() WHERE invoice_id=$1', [waiting.id]);
      expect((await merchant.list(id)).find((row) => row.id === waiting.id)?.status).toBe('unpaid');
      expect(refresh).toHaveBeenCalledExactlyOnceWith(waiting.id);
    } finally {
      await db.destroy();
    }
  });
});
