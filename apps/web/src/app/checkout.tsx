// nexxo-fp: 5621d30d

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
import { newKey, type PaymentMethod } from './api';
import { Brand } from './ui';
import { CheckoutSummary } from './checkout-summary';
import { useCheckout } from './use-checkout';

const methods = [
  { value: 'card', label: 'Credit/Debit Card', icon: <CreditCardOutlined /> },
  { value: 'bank', label: 'Bank Transfer', icon: <AccountBalanceOutlined /> },
  { value: 'qr', label: 'QR Code', icon: <QrCode2Rounded /> },
  { value: 'wallet', label: 'E-Wallet', icon: <AccountBalanceWalletOutlined /> },
] as const;

const invalidMessage = 'Payment link không tồn tại hoặc không hợp lệ';

export function Checkout({ token }: { token: string }) {
  const {
    invoice,
    loading,
    invalid,
    error,
    failure,
    method,
    setMethod,
    reference,
    unconfirmed,
    busy,
    conflictNeedsRefresh,
    expired,
    refresh,
    charge,
  } = useCheckout(token);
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
            <CheckoutSummary invoice={invoice} expired={expired} />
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
