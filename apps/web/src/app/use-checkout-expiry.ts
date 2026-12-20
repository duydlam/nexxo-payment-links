// nexxo-fp: c0c5ecdb

import { useEffect, useState } from 'react';
import type { PublicInvoice } from './api';

export type InvoiceSnapshot = {
  invoice: PublicInvoice;
  receivedAt: number;
  wallTime: number;
  deadline: number | null;
};

export function snapshotInvoice(invoice: PublicInvoice, serverTime: unknown): InvoiceSnapshot {
  const receivedAt = performance.now();
  const serverMillis =
    typeof serverTime === 'string' && /^\d+$/.test(serverTime) ? Number(serverTime) : NaN;
  const expiresAt = Date.parse(invoice.expiresAt);
  const deadline =
    Number.isSafeInteger(serverMillis) && serverMillis > 0 && Number.isFinite(expiresAt)
      ? receivedAt + Math.max(0, expiresAt - serverMillis)
      : null;
  return { invoice, receivedAt, wallTime: Date.now(), deadline };
}

export function clockNeedsSync(snapshot: InvoiceSnapshot) {
  const elapsed = performance.now() - snapshot.receivedAt;
  return Date.now() - snapshot.wallTime - elapsed > 1_000;
}

export function useCheckoutExpiry({
  snapshot,
  busy,
  unconfirmed,
  conflictNeedsRefresh,
  reference,
  refresh,
}: {
  snapshot: InvoiceSnapshot | null;
  busy: boolean;
  unconfirmed: unknown;
  conflictNeedsRefresh: boolean;
  reference: string | null;
  refresh: (checkClock?: boolean) => Promise<void>;
}) {
  const [elapsedSnapshot, setElapsedSnapshot] = useState<InvoiceSnapshot | null>(null);
  useEffect(() => {
    if (busy || !snapshot || snapshot.invoice.status !== 'unpaid' || snapshot.deadline === null)
      return;
    const deadline = snapshot.deadline;
    const activeSnapshot = snapshot;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function checkDeadline() {
      clearTimeout(timer);
      const remaining = deadline - performance.now();
      if (remaining <= 0) setElapsedSnapshot(activeSnapshot);
      else timer = setTimeout(checkDeadline, Math.min(Math.ceil(remaining), 2_147_483_647));
    }
    checkDeadline();
    function onReturn() {
      if (
        !unconfirmed &&
        !conflictNeedsRefresh &&
        !reference &&
        performance.now() < deadline &&
        clockNeedsSync(activeSnapshot)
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

  const expired = !!(
    snapshot?.invoice.status === 'unpaid' &&
    snapshot.deadline !== null &&
    (snapshot.deadline <= snapshot.receivedAt || elapsedSnapshot === snapshot)
  );
  return { expired, markExpired: () => snapshot && setElapsedSnapshot(snapshot) };
}
