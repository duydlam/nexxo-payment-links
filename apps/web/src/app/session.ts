// nexxo-fp: 4a3d9549

import { useCallback, useEffect, useState } from 'react';
import { merchantApi, readSession, SESSION_KEY, type InvoiceInput, type Session } from './api';

const PENDING_PREFIX = 'nexxo.invoice.pending.';
const REVOKED_PREFIX = 'nexxo.session.revoked.';

export type PendingInvoice = {
  merchantId: string;
  sessionId: string;
  key: string;
  payload: InvoiceInput;
};

function pendingKey(merchantId: string) {
  return PENDING_PREFIX + merchantId;
}

export function getPending(merchantId: string): PendingInvoice | null {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(pendingKey(merchantId)) || 'null',
    ) as PendingInvoice | null;
    if (!value || value.merchantId !== merchantId) return null;
    if (localStorage.getItem(REVOKED_PREFIX + value.sessionId)) {
      sessionStorage.removeItem(pendingKey(merchantId));
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

export function savePending(value: PendingInvoice) {
  sessionStorage.setItem(pendingKey(value.merchantId), JSON.stringify(value));
}

export function clearPending(merchantId: string, key: string) {
  if (getPending(merchantId)?.key === key) sessionStorage.removeItem(pendingKey(merchantId));
}

function removeRevokedPending() {
  const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i));
  for (const key of keys) {
    if (key?.startsWith(PENDING_PREFIX)) getPending(key.slice(PENDING_PREFIX.length));
  }
}

function expiry(token: string): number | null {
  try {
    const part = token.split('.')[1];
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return typeof claims.exp === 'number' ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function useSession(validate: boolean) {
  const [session, setSession] = useState<Session | null>(() => readSession());

  const expire = useCallback((sessionId: string) => {
    if (readSession()?.sessionId === sessionId) {
      localStorage.removeItem(SESSION_KEY);
      setSession(null);
    }
  }, []);

  const accept = useCallback((value: Session) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(value));
    setSession(value);
  }, []);

  const logout = useCallback(async () => {
    const current = readSession();
    if (!current) return;
    try {
      await merchantApi.post('/auth/logout', undefined, {
        headers: { Authorization: `Bearer ${current.accessToken}` },
      });
    } catch (error) {
      // An already expired session cannot be revoked again.
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status !== 401) throw error;
    }
    localStorage.setItem(REVOKED_PREFIX + current.sessionId, '1');
    removeRevokedPending();
    expire(current.sessionId);
  }, [expire]);

  useEffect(() => {
    const sync = () => {
      removeRevokedPending();
      const current = readSession();
      if (
        current &&
        (localStorage.getItem(REVOKED_PREFIX + current.sessionId) ||
          (expiry(current.accessToken) !== null &&
            (expiry(current.accessToken) as number) <= Date.now()))
      ) {
        expire(current.sessionId);
      } else {
        setSession(current);
      }
    };
    const onExpired = (event: Event) => expire((event as CustomEvent<string>).detail);
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY || event.key?.startsWith(REVOKED_PREFIX) || event.key === null)
        sync();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    sync();
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', sync);
    window.addEventListener('nexxo:expired', onExpired);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', sync);
      window.removeEventListener('nexxo:expired', onExpired);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [expire]);

  useEffect(() => {
    if (!session) return;
    const time = expiry(session.accessToken);
    if (time === null) return;
    const timer = window.setTimeout(
      () => expire(session.sessionId),
      Math.max(0, Math.min(time - Date.now(), 2147483647)),
    );
    return () => window.clearTimeout(timer);
  }, [session, expire]);

  useEffect(() => {
    if (!validate || !session) return;
    let active = true;
    const sessionId = session.sessionId;
    merchantApi.get('/auth/session').catch((error: unknown) => {
      if (!active || readSession()?.sessionId !== sessionId) return;
      const response = (error as { response?: { status?: number; data?: { message?: string } } })
        .response;
      if (response?.status === 401) {
        if (response.data?.message === 'Session revoked') {
          localStorage.setItem(REVOKED_PREFIX + sessionId, '1');
          removeRevokedPending();
        }
        expire(sessionId);
      }
    });
    return () => {
      active = false;
    };
  }, [validate, session, expire]);

  return { session, accept, logout };
}
