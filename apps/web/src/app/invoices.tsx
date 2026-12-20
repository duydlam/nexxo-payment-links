// nexxo-fp: 75a274d2

import { useMerchantList } from './use-merchant-list';
import { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Menu,
  MenuItem,
  Snackbar,
  TextField,
} from '@mui/material';
import { CreateInvoiceDialog } from './create-invoice-dialog';
import AddRounded from '@mui/icons-material/AddRounded';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import ScheduleRounded from '@mui/icons-material/ScheduleRounded';
import CheckCircleOutlineRounded from '@mui/icons-material/CheckCircleOutlineRounded';
import AccountBalanceWalletOutlined from '@mui/icons-material/AccountBalanceWalletOutlined';
import SearchRounded from '@mui/icons-material/SearchRounded';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import MoreHorizRounded from '@mui/icons-material/MoreHorizRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import {
  errorMessage,
  formatDate,
  newKey,
  paymentUrl,
  readSession,
  uncertain,
  type Invoice,
  type InvoiceInput,
  type InvoiceStatus,
  type Session,
} from './api';
import { cancelInvoiceRequest, createInvoiceRequest } from './invoice-api';
import { formatAmount } from './money';
import { clearPending, getPending, savePending, type PendingInvoice } from './session';
import { EmptyState, StatusChip } from './ui';
import { useInvoiceFilters } from './use-invoice-filters';

const statuses: InvoiceStatus[] = ['unpaid', 'pending', 'paid', 'cancelled', 'expired'];

export function Invoices({ session }: { session: Session }) {
  const { items: invoices, loading, error, refresh } = useMerchantList<Invoice>('/invoices');
  const [notice, setNotice] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [linkFallback, setLinkFallback] = useState('');
  const [menu, setMenu] = useState<{ invoice: Invoice; anchor: HTMLElement } | null>(null);
  const { query, setQuery, filter, setFilter, visible } = useInvoiceFilters(invoices);
  const [pending, setPending] = useState(() => getPending(session.merchant.id));
  const [sendBusy, setSendBusy] = useState(false);
  const [sendError, setSendError] = useState('');

  async function sendInvoice(request: PendingInvoice) {
    if (readSession()?.sessionId !== session.sessionId || sendBusy) return;
    // A manual retry after a new login belongs to the current session.
    const current = { ...request, sessionId: session.sessionId };
    try {
      savePending(current);
    } catch {
      setSendError('Không thể lưu yêu cầu trong tab này. Kiểm tra bộ nhớ trình duyệt rồi thử lại.');
      return;
    }
    setPending(current);
    setSendBusy(true);
    setSendError('');
    try {
      await createInvoiceRequest(current.payload, current.key, session);
      clearPending(current.merchantId, current.key);
      if (readSession()?.sessionId !== session.sessionId) return;
      setPending(null);
      setCreateOpen(false);
      setNotice('Đã tạo hóa đơn.');
      void refresh();
    } catch (caught) {
      if (readSession()?.sessionId !== session.sessionId) return;
      const status = (caught as { response?: { status?: number } }).response?.status;
      if (uncertain(caught) || status === 401 || status === 429) {
        setSendError('Chưa xác định được kết quả tạo hóa đơn. Hãy thử gửi lại yêu cầu gốc.');
      } else {
        clearPending(current.merchantId, current.key);
        setPending(null);
        setSendError(errorMessage(caught));
      }
      setCreateOpen(false);
    } finally {
      setSendBusy(false);
    }
  }

  function create(payload: InvoiceInput) {
    const existing = getPending(session.merchant.id);
    if (existing) {
      setPending(existing);
      setCreateOpen(false);
      return;
    }
    void sendInvoice({
      merchantId: session.merchant.id,
      sessionId: session.sessionId,
      key: newKey(),
      payload,
    });
  }

  async function cancel() {
    if (!cancelTarget || cancelBusy || readSession()?.sessionId !== session.sessionId) return;
    setCancelBusy(true);
    setCancelError('');
    try {
      await cancelInvoiceRequest(cancelTarget.id);
      setCancelTarget(null);
      setNotice('Đã hủy hóa đơn.');
      void refresh();
    } catch (caught) {
      setCancelError(errorMessage(caught));
    } finally {
      setCancelBusy(false);
    }
  }

  async function copy(invoice: Invoice) {
    setMenu(null);
    const url = paymentUrl(invoice.token);
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Đã sao chép link thanh toán.');
    } catch {
      setLinkFallback(url);
    }
  }

  const stats = [
    {
      label: 'Tổng hóa đơn',
      icon: <ReceiptLongOutlined />,
      count: invoices.length,
      featured: true,
    },
    {
      label: 'Chưa thanh toán',
      icon: <AccountBalanceWalletOutlined />,
      count: invoices.filter((i) => i.status === 'unpaid').length,
    },
    {
      label: 'Đang xử lý',
      icon: <ScheduleRounded />,
      count: invoices.filter((i) => i.status === 'pending').length,
    },
    {
      label: 'Đã thanh toán',
      icon: <CheckCircleOutlineRounded />,
      count: invoices.filter((i) => i.status === 'paid').length,
    },
  ];

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="section-kicker">
            <span className="kicker-dot" /> KHÔNG GIAN MERCHANT
          </div>
          <h1>Hóa đơn thanh toán</h1>
          <p>Tạo và quản lý các link thanh toán của bạn.</p>
        </div>
        <Button
          variant="contained"
          startIcon={<AddRounded />}
          disabled={!!pending || sendBusy}
          onClick={() => {
            setSendError('');
            setCreateOpen(true);
          }}
        >
          Tạo hóa đơn
        </Button>
      </div>
      <div className="stats-grid">
        {stats.map((stat) => (
          <div className={`stat-card ${stat.featured ? 'featured' : ''}`} key={stat.label}>
            <div className="stat-icon">{stat.icon}</div>
            <div className="stat-label">{stat.label}</div>
            <div className="stat-value">{loading && !invoices.length ? '—' : stat.count}</div>
          </div>
        ))}
      </div>
      {pending && (
        <Alert
          severity="warning"
          className="pending-alert"
          action={
            <Button color="inherit" disabled={sendBusy} onClick={() => void sendInvoice(pending)}>
              Thử gửi lại
            </Button>
          }
        >
          Có một yêu cầu tạo hóa đơn chưa xác định kết quả. Gửi lại yêu cầu gốc trước khi tạo mới.
        </Alert>
      )}
      {sendError && !createOpen && (
        <Alert severity="error" className="pending-alert" onClose={() => setSendError('')}>
          {sendError}
        </Alert>
      )}
      {error && (
        <Alert
          severity="error"
          className="pending-alert"
          action={
            <Button color="inherit" onClick={() => void refresh()}>
              Thử lại
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      <section className="data-panel">
        <div className="panel-heading">
          <div>
            <h2>Danh sách hóa đơn</h2>
            <p>Trạng thái và link của các hóa đơn đã tạo.</p>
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
        <div className="table-toolbar">
          <TextField
            placeholder="Tìm theo mô tả hoặc mã"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            slotProps={{
              input: { startAdornment: <SearchRounded className="search-icon" fontSize="small" /> },
              htmlInput: { 'aria-label': 'Tìm hóa đơn' },
            }}
          />
          <TextField
            select
            value={filter}
            onChange={(event) => setFilter(event.target.value as InvoiceStatus | 'all')}
            label="Trạng thái"
          >
            <MenuItem value="all">Tất cả</MenuItem>
            {statuses.map((status) => (
              <MenuItem key={status} value={status}>
                {status}
              </MenuItem>
            ))}
          </TextField>
        </div>
        {visible.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Hóa đơn</th>
                  <th>Số tiền</th>
                  <th>Trạng thái</th>
                  <th>Hết hạn</th>
                  <th>
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <strong className="invoice-description">{invoice.description}</strong>
                      <span className="row-id">{invoice.id}</span>
                    </td>
                    <td className="amount-cell">
                      {formatAmount(invoice.amount, invoice.currency)}
                    </td>
                    <td>
                      <StatusChip status={invoice.status} />
                    </td>
                    <td className="date-cell">{formatDate(invoice.expiresAt)}</td>
                    <td>
                      <div className="row-actions">
                        <Button
                          className="copy-button"
                          startIcon={<ContentCopyRounded fontSize="small" />}
                          onClick={() => void copy(invoice)}
                        >
                          Sao chép link
                        </Button>
                        <Button
                          className="more-button"
                          aria-label={`Thao tác hóa đơn ${invoice.id}`}
                          onClick={(event) => setMenu({ invoice, anchor: event.currentTarget })}
                        >
                          <MoreHorizRounded />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<ReceiptLongOutlined />}
            title={
              loading
                ? 'Đang tải hóa đơn'
                : query || filter !== 'all'
                  ? 'Không tìm thấy hóa đơn'
                  : 'Chưa có hóa đơn'
            }
            action={
              !loading && !query && filter === 'all' && !pending ? (
                <Button
                  variant="contained"
                  startIcon={<AddRounded />}
                  onClick={() => setCreateOpen(true)}
                >
                  Tạo hóa đơn đầu tiên
                </Button>
              ) : undefined
            }
          >
            {query || filter !== 'all'
              ? 'Thử thay đổi từ khóa hoặc bộ lọc.'
              : 'Khi bạn tạo hóa đơn, link thanh toán sẽ xuất hiện tại đây.'}
          </EmptyState>
        )}
      </section>
      {menu && (
        <Menu anchorEl={menu.anchor} open onClose={() => setMenu(null)}>
          <MenuItem
            component="a"
            href={paymentUrl(menu.invoice.token)}
            target="_blank"
            rel="noreferrer"
            onClick={() => setMenu(null)}
          >
            <OpenInNewRounded fontSize="small" sx={{ mr: 1 }} />
            Mở link
          </MenuItem>
          {menu.invoice.status === 'unpaid' && (
            <MenuItem
              onClick={() => {
                setCancelTarget(menu.invoice);
                setCancelError('');
                setMenu(null);
              }}
            >
              Hủy hóa đơn
            </MenuItem>
          )}
        </Menu>
      )}
      {createOpen && (
        <CreateInvoiceDialog
          error={sendError}
          busy={sendBusy}
          onClose={() => setCreateOpen(false)}
          onCreate={create}
        />
      )}
      <Dialog
        open={!!cancelTarget}
        onClose={() => !cancelBusy && setCancelTarget(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>Hủy hóa đơn?</DialogTitle>
        <DialogContent>
          <p>Link này sẽ không thể nhận thanh toán sau khi hủy.</p>
          {cancelError && <Alert severity="error">{cancelError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelTarget(null)} disabled={cancelBusy}>
            Quay lại
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={cancelBusy}
            onClick={() => void cancel()}
          >
            Xác nhận hủy
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={!!linkFallback} onClose={() => setLinkFallback('')} fullWidth maxWidth="sm">
        <DialogTitle>Link thanh toán</DialogTitle>
        <DialogContent>
          <p>Sao chép đường dẫn bên dưới để chia sẻ.</p>
          <TextField value={linkFallback} slotProps={{ input: { readOnly: true } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLinkFallback('')}>Đóng</Button>
        </DialogActions>
      </Dialog>
      <Snackbar
        open={!!notice}
        autoHideDuration={3500}
        onClose={() => setNotice('')}
        message={notice}
      />
    </>
  );
}
