// nexxo-fp: 55b6244f
import type { DataSource } from 'typeorm';
import { ServiceUnavailableException } from '@nestjs/common';
import { auditRejectedCharge } from './rejection-audit';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PaymentAdmission, PaymentAdmissionPool } from './payment-admission-pool';

const bodyReadTimeoutMs = 5000;

export interface PaymentRequest extends IncomingMessage {
  paymentReceivedAt?: Date;
  paymentAdmission?: PaymentAdmission;
}

export function paymentAdmissionMiddleware(pool: PaymentAdmissionPool, db: DataSource) {
  return (request: PaymentRequest, response: ServerResponse, next: (error?: unknown) => void) => {
    const path = (request.url ?? '').split('?')[0];
    const match = /^\/api\/public\/([^/]+)\/charge\/?$/i.exec(path);
    if (request.method !== 'POST' || !match) {
      next();
      return;
    }
    const receivedAt = new Date();
    const started = performance.now();
    request.paymentReceivedAt = receivedAt;
    let closed = false;
    let admission: PaymentAdmission | undefined;
    let timer: NodeJS.Timeout | undefined;
    const close = () => {
      closed = true;
      if (timer) clearTimeout(timer);
      if (admission) void admission.close().catch(() => undefined);
    };
    request.once('aborted', close);
    response.once('close', close);
    response.once('finish', close);

    void (async () => {
      let token: string;
      try {
        token = decodeURIComponent(match[1]);
      } catch {
        // Let the router reject malformed URL parameters.
        if (!closed) next();
        return;
      }
      try {
        admission = await pool.admit(token, receivedAt, started);
        if (closed) {
          if (admission) await admission.close();
          return;
        }
        request.paymentAdmission = admission;
        if (admission) {
          // A client cannot reserve the expiry lock indefinitely by sending
          // headers and withholding its body.
          timer = setTimeout(() => {
            if (!admission?.isOpen) return;
            close();
            void auditRejectedCharge(db, token, 'body_timeout');
            response.writeHead(408, { Connection: 'close' });
            response.end();
          }, bodyReadTimeoutMs);
          timer.unref();
        }
        next();
      } catch (error) {
        if (!closed) {
          if (error instanceof ServiceUnavailableException)
            void auditRejectedCharge(db, token, 'admission_unavailable');
          next(error);
        }
      }
    })();
  };
}
