// nexxo-fp: 300098b4

import { useState, type ReactNode } from 'react';
import { Avatar, Button, Menu, MenuItem } from '@mui/material';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import type { Session } from './api';
import { Brand, LinkTo } from './ui';

export function Shell({
  session,
  page,
  navigate,
  onLogout,
  children,
}: {
  session: Session;
  page: 'invoices' | 'reconciliations';
  navigate: (path: string) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <div className="workspace">
      <header className="workspace-header">
        <div className="header-inner">
          <LinkTo href="/invoices" navigate={navigate} className="brand-link">
            <Brand />
          </LinkTo>
          <nav className="main-nav" aria-label="Điều hướng merchant">
            <LinkTo
              href="/invoices"
              navigate={navigate}
              className={page === 'invoices' ? 'nav-item active' : 'nav-item'}
            >
              <ReceiptLongOutlined fontSize="small" /> Hóa đơn
            </LinkTo>
            <LinkTo
              href="/reconciliations"
              navigate={navigate}
              className={page === 'reconciliations' ? 'nav-item active' : 'nav-item'}
            >
              <FactCheckOutlined fontSize="small" /> Đối soát
            </LinkTo>
          </nav>
          <Button
            className="profile-button"
            color="inherit"
            onClick={(event) => setAnchor(event.currentTarget)}
            aria-haspopup="menu"
            aria-expanded={!!anchor}
          >
            <Avatar className="profile-avatar">
              {session.merchant.displayName.trim().charAt(0).toUpperCase()}
            </Avatar>
            <span className="profile-name">{session.merchant.displayName}</span>
            <ExpandMoreRounded fontSize="small" />
          </Button>
          <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            <div className="profile-details">
              <strong>{session.merchant.displayName}</strong>
              <span>{session.merchant.email}</span>
            </div>
            <MenuItem
              onClick={() => {
                setAnchor(null);
                onLogout();
              }}
            >
              <LogoutRounded fontSize="small" sx={{ mr: 1 }} />
              Đăng xuất
            </MenuItem>
          </Menu>
        </div>
      </header>
      <main className="workspace-main">{children}</main>
      <footer className="workspace-footer">
        <span>Nexxo Payment Links</span>
        <span>Không gian merchant</span>
      </footer>
    </div>
  );
}
