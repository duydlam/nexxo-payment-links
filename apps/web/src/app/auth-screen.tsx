// nexxo-fp: 8f6aaef4

import { validLabel, passwordLength } from './text-length';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, IconButton, InputAdornment, TextField } from '@mui/material';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import VisibilityRounded from '@mui/icons-material/VisibilityRounded';
import VisibilityOffRounded from '@mui/icons-material/VisibilityOffRounded';
import LockOutlined from '@mui/icons-material/LockOutlined';
import ShieldOutlined from '@mui/icons-material/ShieldOutlined';
import { errorMessage, publicApi, type Session } from './api';
import { Brand, HeroArt, LinkTo } from './ui';

export function AuthScreen({
  register,
  navigate,
  onSession,
}: {
  register: boolean;
  navigate: (path: string) => void;
  onSession: (session: Session) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Nhập địa chỉ email hợp lệ.';
    const size = passwordLength(password);
    if (size < 8 || size > 128) next.password = 'Mật khẩu cần từ 8 đến 128 ký tự.';
    if (register && !validLabel(displayName, 100))
      next.displayName = 'Nhập tên từ 1 đến 100 ký tự.';
    setErrors(next);
    setError('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const response = await publicApi.post<Session>(register ? '/auth/register' : '/auth/login', {
        email: email.trim(),
        password,
        ...(register ? { displayName: displayName.trim() } : {}),
      });
      if (!active.current) return;
      onSession(response.data);
      navigate('/invoices');
    } catch (caught) {
      if (active.current) setError(errorMessage(caught));
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-story">
        <div className="story-brand">
          <Brand light />
        </div>
        <div className="story-content">
          <div className="story-kicker">
            <span className="kicker-line" /> KHÔNG GIAN THANH TOÁN
          </div>
          <h1>
            Gửi link dễ dàng.
            <br />
            <span>Nhận tiền rõ ràng.</span>
          </h1>
          <p>
            Tạo yêu cầu thanh toán, chia sẻ đường dẫn và theo dõi mọi giao dịch trong một không
            gian.
          </p>
        </div>
        <div className="story-art">
          <HeroArt />
        </div>
        <div className="story-footer">
          <span>
            <span className="story-indicator" /> Payment Links
          </span>
          <span className="story-footer-rule" />
          <ShieldOutlined fontSize="small" /> <span>Phiên an toàn</span>
        </div>
      </section>
      <section className="auth-panel">
        <div className="mobile-brand">
          <Brand />
        </div>
        <div className="auth-form-wrap">
          <div className="section-kicker">
            <span className="kicker-dot" /> CỔNG MERCHANT
          </div>
          <h2>{register ? 'Tạo tài khoản' : 'Đăng nhập'}</h2>
          <p className="form-intro">
            {register
              ? 'Bắt đầu quản lý payment link cho doanh nghiệp của bạn.'
              : 'Truy cập không gian quản lý payment link của bạn.'}
          </p>
          <form onSubmit={(event) => void submit(event)} noValidate className="auth-form">
            {error && <Alert severity="error">{error}</Alert>}
            {register && (
              <TextField
                label="Tên hiển thị"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                error={!!errors.displayName}
                helperText={errors.displayName}
                autoComplete="organization"
                autoFocus
              />
            )}
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={!!errors.email}
              helperText={errors.email}
              autoComplete="email"
              autoFocus={!register}
            />
            <TextField
              label="Mật khẩu"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={!!errors.password}
              helperText={errors.password}
              autoComplete={register ? 'new-password' : 'current-password'}
              slotProps={{
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        edge="end"
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? <VisibilityOffRounded /> : <VisibilityRounded />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />
            <Button
              type="submit"
              variant="contained"
              disabled={busy}
              className="auth-submit"
              endIcon={<ArrowForwardRounded />}
            >
              {busy ? 'Đang xử lý…' : register ? 'Tạo tài khoản' : 'Đăng nhập'}
            </Button>
          </form>
          <p className="auth-switch">
            {register ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '}
            <LinkTo href={register ? '/login' : '/register'} navigate={navigate}>
              {register ? 'Đăng nhập' : 'Đăng ký'}
            </LinkTo>
          </p>
          <div className="auth-security">
            <LockOutlined fontSize="small" /> Phiên đăng nhập được bảo vệ
          </div>
        </div>
      </section>
    </main>
  );
}
