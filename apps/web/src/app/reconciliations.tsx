// nexxo-fp: 57a950d7

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@mui/material';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import { errorMessage, formatDate, merchantApi, type Reconciliation } from './api';
import { formatAmount } from './money';
import { EmptyState } from './ui';

export function Reconciliations() {
  const [items, setItems] = useState<Reconciliation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await merchantApi.get<Reconciliation[]>('/reconciliations');
      setItems(response.data);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="section-kicker">
            <span className="kicker-dot" /> KHÔNG GIAN MERCHANT
          </div>
          <h1>Đối soát thanh toán</h1>
          <p>Theo dõi các giao dịch cần đối soát của bạn.</p>
        </div>
        <Button
          variant="outlined"
          startIcon={<RefreshRounded />}
          disabled={loading}
          onClick={() => void refresh()}
        >
          Làm mới
        </Button>
      </div>
      {error && (
        <Alert severity="error" className="pending-alert">
          {error}
        </Alert>
      )}
      <section className="data-panel">
        <div className="panel-heading">
          <div>
            <h2>Danh sách đối soát</h2>
            <p>Thông tin chỉ đọc của các giao dịch được ghi nhận.</p>
          </div>
          <span className="count-pill">{items.length} mục</span>
        </div>
        {items.length ? (
          <div className="table-scroll">
            <table className="data-table reconciliation-table">
              <thead>
                <tr>
                  <th>Hóa đơn</th>
                  <th>Lần thanh toán</th>
                  <th>Giao dịch</th>
                  <th>Số tiền</th>
                  <th>Phương thức</th>
                  <th>Lý do</th>
                  <th>Thời điểm</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={`${item.attemptId}:${item.transactionId}:${item.reason}`}>
                    <td className="row-id">{item.invoiceId}</td>
                    <td className="row-id">{item.attemptId}</td>
                    <td className="row-id">{item.transactionId}</td>
                    <td className="amount-cell">{formatAmount(item.amount, item.currency)}</td>
                    <td>{methodLabels[item.method]}</td>
                    <td>
                      <span className="reason-pill">{item.reason}</span>
                    </td>
                    <td className="date-cell">{formatDate(item.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<FactCheckOutlined />}
            title={loading ? 'Đang tải đối soát' : 'Chưa có mục đối soát'}
          >
            Các giao dịch cần đối soát sẽ được hiển thị tại đây.
          </EmptyState>
        )}
      </section>
    </>
  );
}

export const methodLabels = {
  card: 'Credit/Debit Card',
  bank: 'Bank Transfer',
  qr: 'QR Code',
  wallet: 'E-Wallet',
};
