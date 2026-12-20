// nexxo-fp: 5f8bb3df

import { useState, type FormEvent } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  TextField,
} from '@mui/material';
import { validLabel } from './text-length';
import { parseAmount, type Currency } from './money';
import type { InvoiceInput } from './api';

export function CreateInvoiceDialog({
  error,
  busy,
  onClose,
  onCreate,
}: {
  error: string;
  busy: boolean;
  onClose: () => void;
  onCreate: (input: InvoiceInput) => void;
}) {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('VND');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!validLabel(description, 255)) next.description = 'Nhập mô tả từ 1 đến 255 ký tự.';
    let minor = '';
    try {
      minor = parseAmount(amount, currency);
    } catch (caught) {
      next.amount = (caught as Error).message;
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    onCreate({ description: description.trim(), amount: minor, currency });
  }

  return (
    <Dialog open onClose={() => !busy && onClose()} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>Tạo hóa đơn</DialogTitle>
        <DialogContent className="create-fields">
          {error && <Alert severity="error">{error}</Alert>}
          <p>Thông tin hóa đơn sẽ được cố định sau khi tạo.</p>
          <TextField
            label="Mô tả khoản thu"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            error={!!errors.description}
            helperText={errors.description}
            autoFocus
          />
          <div className="amount-fields">
            <TextField
              label="Số tiền"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              error={!!errors.amount}
              helperText={errors.amount || 'Ví dụ 1234.50'}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              select
              label="Loại tiền"
              value={currency}
              onChange={(event) => setCurrency(event.target.value as Currency)}
            >
              <MenuItem value="VND">VND</MenuItem>
              <MenuItem value="USD">USD</MenuItem>
            </TextField>
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button type="submit" variant="contained" disabled={busy}>
            {busy ? 'Đang tạo…' : 'Tạo hóa đơn'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
