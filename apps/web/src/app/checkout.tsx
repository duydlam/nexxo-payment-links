// nexxo-fp: 5621d30d

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  CircularProgress,
  Radio,
  RadioGroup,
  FormControlLabel,
} from '@mui/material';
import CreditCardOutlined from '@mui/icons-material/CreditCardOutlined';
import AccountBalanceOutlined from '@mui/icons-material/AccountBalanceOutlined';
import QrCode2Rounded from '@mui/icons-material/QrCode2Rounded';
import AccountBalanceWalletOutlined from '@mui/icons-material/AccountBalanceWalletOutlined';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import ShieldOutlined from '@mui/icons-material/ShieldOutlined';
import LinkOffRounded from '@mui/icons-material/LinkOffRounded';
import CheckCircleOutlineRounded from '@mui/icons-material/CheckCircleOutlineRounded';
import HourglassEmptyRounded from '@mui/icons-material/HourglassEmptyRounded';
import {
  errorMessage,
  formatDate,
  idempotency,
  newKey,
  publicApi,
  uncertain,
  type ChargeInput,
  type ChargeResult,
  type PaymentMethod,
  type PublicInvoice,
} from './api';
import { formatAmount } from './money';
import { Brand, StatusChip } from './ui';

const methods = [
  { value: 'card', label: 'Credit/Debit Card', icon: <CreditCardOutlined /> },
  { value: 'bank', label: 'Bank Transfer', icon: <AccountBalanceOutlined /> },
  { value: 'qr', label: 'QR Code', icon: <QrCode2Rounded /> },
  { value: 'wallet', label: 'E-Wallet', icon: <AccountBalanceWalletOutlined /> },
] as const;

const invalidMessage = 'Payment link không tồn tại hoặc không hợp lệ';
const maxTimeout = 2_147_483_647;

type InvoiceSnapshot = {
  invoice: PublicInvoice;
  receivedAt: number;
  wallTime: number;
  deadline: number | null;
};

function snapshotInvoice(invoice: PublicInvoice, serverTime: unknown): InvoiceSnapshot {
  const receivedAt = performance.now();
  const serverMillis =
    typeof serverTime === 'string' && /^\d+$/.test(serverTime) ? Number(serverTime) : NaN;
  const expiresAt = Date.parse(invoice.expiresAt);
  // Without a valid server sample, only the server's status can establish expiry.
  const deadline =
    Number.isSafeInteger(serverMillis) && serverMillis > 0 && Number.isFinite(expiresAt)
      ? receivedAt + Math.max(0, expiresAt - serverMillis)
      : null;
  return { invoice, receivedAt, wallTime: Date.now(), deadline };
}

// A suspended device can pause performance.now(). A wall-clock jump is only
// a reason to ask the server, never evidence that a link has expired.
function clockNeedsSync(snapshot: InvoiceSnapshot) {
  const elapsed = performance.now() - snapshot.receivedAt;
  return Date.now() - snapshot.wallTime - elapsed > 1_000;
}

export function Checkout({ token }: { token: string }) {
  const [snapshot, setSnapshot] = useState<InvoiceSnapshot | null>(null);
  const [elapsedSnapshot, setElapsedSnapshot] = useState<InvoiceSnapshot | null>(null);
  const invoice = snapshot?.invoice ?? null;
  const acceptInvoice = useCallback((next: PublicInvoice, serverTime: unknown) => {
    setSnapshot(snapshotInvoice(next, serverTime));
  }, []);
  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState('');
  const [failure, setFailure] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [reference, setReference] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<{ key: string; input: ChargeInput } | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflictNeedsRefresh, setConflictNeedsRefresh] = useState(false);

  useEffect(() => {
    let active = true;
    if (!/^[a-f0-9]{64}$/.test(token)) {
      setInvalid(true);
      setLoading(false);
      return;
    }
    publicApi
      .get<PublicInvoice>(`/public/${token}`)
      .then(({ data, headers }) => {
        if (active) acceptInvoice(data, headers?.['x-server-time']);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if ((caught as { response?: { status?: number } }).response?.status === 404)
          setInvalid(true);
        else setError(errorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, acceptInvoice]);

  const refreshing = useRef(false);
  const refresh = useCallback(
    async (checkClock = false) => {
      if (busy || refreshing.current) return;
      refreshing.current = true;
      setBusy(true);
      setError('');
      setFailure(false);
      try {
        if (reference) {
          const { data, headers } = await publicApi.get<ChargeResult>(
            `/public/${token}/attempts/${encodeURIComponent(reference)}`,
          );
          acceptInvoice(data.invoice, headers?.['x-server-time']);
          if (data.status !== 'pending') {
            setReference(null);
            if (
              data.status === 'failed' &&
              (data.invoice.status === 'unpaid' || data.invoice.status === 'expired')
            )
              setFailure(true);
          }
        } else {
          const { data, headers } = await publicApi.get<PublicInvoice>(`/public/${token}`);
          acceptInvoice(data, headers?.['x-server-time']);
          setConflictNeedsRefresh(false);
          if (['paid', 'cancelled', 'expired'].includes(data.status)) {
            setUnconfirmed(null);
            setReference(null);
          }
        }
      } catch (caught) {
        if (checkClock) setConflictNeedsRefresh(true);
        setError(errorMessage(caught));
      } finally {
        refreshing.current = false;
        setBusy(false);
      }
    },
    [acceptInvoice, busy, reference, token],
  );

  useEffect(() => {
    if (busy || !snapshot || snapshot.invoice.status !== 'unpaid' || snapshot.deadline === null)
      return;
    const deadline = snapshot.deadline;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function checkDeadline() {
      clearTimeout(timer);
      const remaining = deadline - performance.now();
      if (remaining <= 0) {
        setElapsedSnapshot(snapshot);
      } else {
        timer = setTimeout(checkDeadline, Math.min(Math.ceil(remaining), maxTimeout));
      }
    }
    checkDeadline();
    function onReturn() {
      if (
        snapshot &&
        !unconfirmed &&
        !conflictNeedsRefresh &&
        !reference &&
        performance.now() < deadline &&
        clockNeedsSync(snapshot)
      ) {
        void refresh(true);
        return;
      }
      checkDeadline();
    }
    function onVisible() {
      if (document.visibilityState === 'visible') onReturn();
    }
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('resume', onReturn);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('resume', onReturn);
      window.removeEventListener('pageshow', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [snapshot, busy, conflictNeedsRefresh, reference, refresh, unconfirmed]);

  async function charge(request: { key: string; input: ChargeInput }) {
    if (busy || refreshing.current) return;
    // A throttled timer may run after a click in a background tab. Recheck before a new charge.
    if (!unconfirmed && snapshot?.deadline != null && performance.now() >= snapshot.deadline) {
      setElapsedSnapshot(snapshot);
      return;
    }
    if (!unconfirmed && snapshot?.deadline != null && clockNeedsSync(snapshot)) {
      await refresh(true);
      return;
    }
    setBusy(true);
    setError('');
    setFailure(false);
    try {
      const { data, headers } = await publicApi.post<ChargeResult>(
        `/public/${token}/charge`,
        request.input,
        idempotency(request.key),
      );
      setUnconfirmed(null);
      acceptInvoice(data.invoice, headers?.['x-server-time']);
      setReference(data.status === 'succeeded' ? null : data.reference);
    } catch (caught) {
      const status = (caught as { response?: { status?: number } }).response?.status;
      if (uncertain(caught) || status === 429) {
        setUnconfirmed(request);
        setError('Mất kết nối. Chưa xác định được kết quả thanh toán.');
      } else if (status === 409) {
        setUnconfirmed(null);
        try {
          const { data, headers } = await publicApi.get<PublicInvoice>(`/public/${token}`);
          acceptInvoice(data, headers?.['x-server-time']);
          setConflictNeedsRefresh(false);
          setError(
            data.status === 'pending'
              ? 'Yêu cầu thanh toán khác đang được xử lý. Hãy làm mới trạng thái.'
              : data.status === 'unpaid'
                ? 'Yêu cầu thanh toán khác không được tiếp nhận. Bạn có thể thử lại.'
                : '',
          );
        } catch (refreshError) {
          setConflictNeedsRefresh(true);
          setError(errorMessage(refreshError));
        }
      } else {
        setUnconfirmed(null);
        setError(errorMessage(caught));
      }
    } finally {
      setBusy(false);
    }
  }

  const expired =
    invoice?.status === 'unpaid' &&
    snapshot?.deadline != null &&
    (snapshot.deadline <= snapshot.receivedAt || elapsedSnapshot === snapshot);
  const canCharge =
    invoice?.status === 'unpaid' && !expired && !reference && !unconfirmed && !conflictNeedsRefresh;

  return (
    <div className="checkout-page">
      <header className="checkout-header">
        <Brand />
        <span className="secure-pill">
          <ShieldOutlined fontSize="small" /> Thanh toán mô phỏng
        </span>
      </header>
      <main className="checkout-main">
        {loading ? (
          <div className="checkout-message">
            <CircularProgress size={30} />
            <p>Đang tải payment link…</p>
          </div>
        ) : invalid ? (
          <div className="checkout-message">
            <div className="empty-icon">
              <LinkOffRounded />
            </div>
            <h1>{invalidMessage}</h1>
          </div>
        ) : !invoice ? (
          <div className="checkout-message">
            <Alert severity="error">{error || invalidMessage}</Alert>
            <Button
              startIcon={<RefreshRounded />}
              variant="outlined"
              onClick={() => void refresh()}
              disabled={busy}
            >
              Làm mới
            </Button>
          </div>
        ) : (
          <div className="checkout-card">
            <section className="checkout-summary">
              <div className="summary-pattern" aria-hidden="true" />
              <div className="summary-content">
                <div className="story-kicker">
                  <span className="kicker-line" /> PAYMENT LINK
                </div>
                <p className="summary-caption">Số tiền thanh toán</p>
                <h1 className="checkout-amount">
                  {formatAmount(invoice.amount, invoice.currency)}
                </h1>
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
                      <StatusChip status={expired ? 'expired' : invoice.status} />
                    </dd>
                  </div>
                </dl>
              </div>
            </section>
            <section className="checkout-actions">
              <div className="section-kicker">
                <span className="kicker-dot" /> THANH TOÁN
              </div>
              <h2>{canCharge ? 'Phương thức thanh toán' : 'Trạng thái thanh toán'}</h2>
              {canCharge && (
                <p className="checkout-intro">
                  Chọn phương thức và kết quả mô phỏng cho yêu cầu này.
                </p>
              )}
              {error && <Alert severity="error">{error}</Alert>}
              {failure && (
                <Alert severity="error">
                  Thanh toán thất bại. Bạn có thể thử lại nếu link còn hạn.
                </Alert>
              )}
              {canCharge ? (
                <>
                  <RadioGroup
                    value={method}
                    onChange={(event) => setMethod(event.target.value as PaymentMethod)}
                    className="method-grid"
                    aria-label="Phương thức thanh toán"
                  >
                    {methods.map((item) => (
                      <FormControlLabel
                        key={item.value}
                        value={item.value}
                        className={`method-option ${method === item.value ? 'selected' : ''}`}
                        disabled={busy}
                        control={<Radio size="small" />}
                        label={
                          <span className="method-label">
                            <span className="method-icon">{item.icon}</span>
                            {item.label}
                          </span>
                        }
                      />
                    ))}
                  </RadioGroup>
                  <div className="charge-buttons">
                    <Button
                      variant="contained"
                      disabled={busy}
                      onClick={() =>
                        void charge({ key: newKey(), input: { method, outcome: 'success' } })
                      }
                    >
                      Charge Success
                    </Button>
                    <Button
                      variant="outlined"
                      disabled={busy}
                      onClick={() =>
                        void charge({ key: newKey(), input: { method, outcome: 'fail' } })
                      }
                    >
                      Charge Fail
                    </Button>
                  </div>
                </>
              ) : conflictNeedsRefresh ? null : unconfirmed ? (
                <Button
                  variant="contained"
                  disabled={busy}
                  onClick={() => void charge(unconfirmed)}
                >
                  Thử gửi lại
                </Button>
              ) : (
                <div className="checkout-state">
                  {invoice.status === 'paid' ? (
                    <>
                      <CheckCircleOutlineRounded />
                      <strong>Đã thanh toán</strong>
                      <span>Hóa đơn đã được thanh toán.</span>
                    </>
                  ) : invoice.status === 'pending' ||
                    (reference && !expired && invoice.status === 'unpaid') ? (
                    <>
                      <HourglassEmptyRounded />
                      <strong>Đang xử lý</strong>
                      <span>Bấm Làm mới để kiểm tra kết quả.</span>
                    </>
                  ) : (
                    <>
                      <HourglassEmptyRounded />
                      <strong>
                        {expired || invoice.status === 'expired'
                          ? 'Link đã hết hạn'
                          : 'Link đã hủy'}
                      </strong>
                      <span>Link này không thể nhận thêm thanh toán.</span>
                    </>
                  )}
                </div>
              )}
              <Button
                className="refresh-checkout"
                variant="outlined"
                startIcon={<RefreshRounded />}
                disabled={busy}
                onClick={() => void refresh()}
              >
                {conflictNeedsRefresh ? 'Làm mới trạng thái' : 'Làm mới'}
              </Button>
            </section>
          </div>
        )}
      </main>
      <footer className="checkout-footer">
        <ShieldOutlined fontSize="small" /> Nexxo Payment Links
      </footer>
    </div>
  );
}
