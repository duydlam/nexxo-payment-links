// nexxo-fp: fd6ab219
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, merchantApi } from './api';

export function useMerchantList<T>(path: '/invoices' | '/reconciliations') {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError('');
    try {
      const { data } = await merchantApi.get<T[]>(path, { signal });
      if (!signal.aborted) setItems(data);
    } catch (caught) {
      if (!signal.aborted) setError(errorMessage(caught));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void refresh();
    return () => active.current?.abort();
  }, [refresh]);

  return { items, loading, error, refresh };
}
