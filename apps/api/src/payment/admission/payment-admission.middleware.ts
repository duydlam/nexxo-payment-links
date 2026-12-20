// nexxo-fp: 9371d9c0
import { HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DataSource } from 'typeorm';

import type { PaymentAdmissionPool } from './payment-admission-pool';
import type { PaymentAdmission } from './payment-admission.transaction';
import { BODY_READ_TIMEOUT_MS } from '../payment.constants';
import { auditRejectedCharge } from './rejection-audit';

export interface PaymentRequest extends IncomingMessage {
  paymentReceivedAt?: Date;
  paymentAdmission?: PaymentAdmission;
}

type Next = (error?: unknown) => void;
const CHARGE_PATH = /^\/api\/public\/([^/]+)\/charge\/?$/i;

export function chargeToken(request: Pick<PaymentRequest, 'method' | 'url'>): string | undefined {
  if (request.method !== 'POST') return undefined;
  const path = (request.url ?? '').split('?')[0];
  const match = CHARGE_PATH.exec(path);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  } // The router rejects malformed URL parameters.
}

export function paymentAdmissionMiddleware(pool: PaymentAdmissionPool, db: DataSource) {
  return (request: PaymentRequest, response: ServerResponse, next: Next) => {
    const receivedAt = new Date();
    const started = performance.now();
    const token = chargeToken(request);
    if (!token) return next();
    request.paymentReceivedAt = receivedAt;
    const lifetime = new AdmissionLifetime(request, response);
    void reserveCharge(pool, db, lifetime, { token, receivedAt, started }, next);
  };
}

async function reserveCharge(
  pool: PaymentAdmissionPool,
  db: DataSource,
  lifetime: AdmissionLifetime,
  { token, receivedAt, started }: { token: string; receivedAt: Date; started: number },
  next: Next,
): Promise<void> {
  try {
    const admission = await pool.admit(token, receivedAt, started);
    if (lifetime.closed) {
      await admission?.close();
      return;
    }
    if (admission)
      lifetime.attach(admission, () => void auditRejectedCharge(db, token, 'body_timeout'));
    next();
  } catch (error) {
    if (lifetime.closed) return;
    if (error instanceof ServiceUnavailableException)
      void auditRejectedCharge(db, token, 'admission_unavailable');
    next(error);
  }
}

// The request can disconnect before the pool has finished opening a transaction.
class AdmissionLifetime {
  closed = false;
  private timer?: NodeJS.Timeout;
  constructor(
    private readonly request: PaymentRequest,
    private readonly response: ServerResponse,
  ) {
    request.once('aborted', this.close);
    response.once('close', this.close);
    response.once('finish', this.close);
  }

  attach(admission: PaymentAdmission, onTimeout: () => void): void {
    this.request.paymentAdmission = admission;
    this.timer = setTimeout(() => {
      if (!admission.isOpen) return;
      this.close();
      onTimeout();
      this.response.writeHead(HttpStatus.REQUEST_TIMEOUT, { Connection: 'close' });
      this.response.end();
    }, BODY_READ_TIMEOUT_MS);
    this.timer.unref();
  }

  private readonly close = (): void => {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    void this.request.paymentAdmission?.close().catch(() => undefined);
  };
}
