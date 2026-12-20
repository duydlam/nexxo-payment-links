// nexxo-fp: 965e04fe

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  errorMessage,
  uncertain,
  type ChargeInput,
  type PaymentMethod,
  type PublicInvoice,
} from './api';
import { getCheckoutAttempt, getCheckoutInvoice, submitCheckoutCharge } from './checkout-api';
import {
  clockNeedsSync,
  snapshotInvoice,
  useCheckoutExpiry,
  type InvoiceSnapshot,
} from './use-checkout-expiry';

type ChargeRequest = { key: string; input: ChargeInput };

export function useCheckout(token: string) {
  const [snapshot, setSnapshot] = useState<InvoiceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState('');
  const [failure, setFailure] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [reference, setReference] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<ChargeRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflictNeedsRefresh, setConflictNeedsRefresh] = useState(false);
  const generation = useRef(0);
  const locked = useRef(false);
  const invoice = snapshot?.invoice ?? null;

  const acceptInvoice = useCallback((next: PublicInvoice, serverTime: unknown) => {
    setSnapshot(snapshotInvoice(next, serverTime));
  }, []);

  useEffect(() => {
    const current = ++generation.current;
    locked.current = false;
    setSnapshot(null);
    setError('');
    setInvalid(false);
    setFailure(false);
    setReference(null);
    setUnconfirmed(null);
    setConflictNeedsRefresh(false);
    setBusy(false);
    setLoading(true);
    if (!/^[a-f0-9]{64}$/.test(token)) {
      setInvalid(true);
      setLoading(false);
      return;
    }
    getCheckoutInvoice(token)
      .then(({ data, headers }) => {
        if (current === generation.current) acceptInvoice(data, headers?.['x-server-time']);
      })
      .catch((caught: unknown) => {
        if (current !== generation.current) return;
        if ((caught as { response?: { status?: number } }).response?.status === 404)
          setInvalid(true);
        else setError(errorMessage(caught));
      })
      .finally(() => {
        if (current === generation.current) setLoading(false);
      });
    return () => {
      if (current === generation.current) generation.current += 1;
    };
  }, [token, acceptInvoice]);

  const refresh = useCallback(
    async (checkClock = false) => {
      if (locked.current) return;
      const current = generation.current;
      locked.current = true;
      setBusy(true);
      setError('');
      setFailure(false);
      try {
        if (reference) {
          const { data, headers } = await getCheckoutAttempt(token, reference);
          if (current !== generation.current) return;
          acceptInvoice(data.invoice, headers?.['x-server-time']);
          if (data.status !== 'pending') {
            setReference(null);
            if (data.status === 'failed' && ['unpaid', 'expired'].includes(data.invoice.status))
              setFailure(true);
          }
        } else {
          const { data, headers } = await getCheckoutInvoice(token);
          if (current !== generation.current) return;
          acceptInvoice(data, headers?.['x-server-time']);
          setConflictNeedsRefresh(false);
          if (['paid', 'cancelled', 'expired'].includes(data.status)) {
            setUnconfirmed(null);
            setReference(null);
          }
        }
      } catch (caught) {
        if (current !== generation.current) return;
        if (checkClock) setConflictNeedsRefresh(true);
        setError(errorMessage(caught));
      } finally {
        if (current === generation.current) {
          locked.current = false;
          setBusy(false);
        }
      }
    },
    [acceptInvoice, reference, token],
  );

  const { expired, markExpired } = useCheckoutExpiry({
    snapshot,
    busy,
    unconfirmed,
    conflictNeedsRefresh,
    reference,
    refresh,
  });

  const charge = useCallback(
    async (request: ChargeRequest) => {
      if (locked.current) return;
      if (!unconfirmed && snapshot?.deadline != null && performance.now() >= snapshot.deadline) {
        markExpired();
        return;
      }
      if (!unconfirmed && snapshot?.deadline != null && clockNeedsSync(snapshot)) {
        await refresh(true);
        return;
      }
      const current = generation.current;
      locked.current = true;
      setBusy(true);
      setError('');
      setFailure(false);
      try {
        const { data, headers } = await submitCheckoutCharge(token, request.input, request.key);
        if (current !== generation.current) return;
        setUnconfirmed(null);
        acceptInvoice(data.invoice, headers?.['x-server-time']);
        setReference(data.status === 'succeeded' ? null : data.reference);
      } catch (caught) {
        if (current !== generation.current) return;
        const status = (caught as { response?: { status?: number } }).response?.status;
        if (uncertain(caught) || status === 429) {
          setUnconfirmed(request);
          setError('Mất kết nối. Chưa xác định được kết quả thanh toán.');
        } else if (status === 409) {
          setUnconfirmed(null);
          try {
            const { data, headers } = await getCheckoutInvoice(token);
            if (current !== generation.current) return;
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
            if (current !== generation.current) return;
            setConflictNeedsRefresh(true);
            setError(errorMessage(refreshError));
          }
        } else {
          setUnconfirmed(null);
          setError(errorMessage(caught));
        }
      } finally {
        if (current === generation.current) {
          locked.current = false;
          setBusy(false);
        }
      }
    },
    [acceptInvoice, markExpired, refresh, snapshot, token, unconfirmed],
  );

  return {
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
  };
}
