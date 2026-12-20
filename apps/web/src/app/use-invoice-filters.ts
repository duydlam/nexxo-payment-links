// nexxo-fp: 0669de48

import { useMemo, useState } from 'react';
import type { Invoice, InvoiceStatus } from './api';

export function useInvoiceFilters(invoices: Invoice[]) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<InvoiceStatus | 'all'>('all');
  const visible = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('vi');
    return invoices.filter((invoice) => {
      const matchesText = `${invoice.description} ${invoice.id}`
        .toLocaleLowerCase('vi')
        .includes(normalizedQuery);
      return matchesText && (filter === 'all' || invoice.status === filter);
    });
  }, [filter, invoices, query]);
  return { query, setQuery, filter, setFilter, visible };
}
