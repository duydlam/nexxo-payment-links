// nexxo-fp: b3246c6e
import {
  ArgumentsHost,
  Logger,
  BadRequestException,
  Catch,
  type ExceptionFilter,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AUDIT_EVENT } from './audit/audit.constants';
import { audit } from './audit/audit.repository';
import { auditRejectedCharge } from './payment/admission/rejection-audit';

interface RequestInfo {
  method: string;
  path: string;
  user?: { sub: string };
  params: { token?: string };
}

// ValidationPipe rejects malformed commands before the domain can audit them.
// Never persist raw bodies, token paths or headers, including in errors.
@Catch(BadRequestException)
export class InvoiceValidationFilter implements ExceptionFilter {
  constructor(private readonly db: DataSource) {}
  async catch(error: BadRequestException, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<RequestInfo>();
    const result = error.getResponse();
    if (
      req.method === 'POST' &&
      typeof result === 'object' &&
      'message' in result &&
      Array.isArray(result.message)
    ) {
      // Express accepts case differences and a trailing slash on these routes.
      if (/^\/api\/invoices\/?$/i.test(req.path) && req.user) {
        try {
          await audit(this.db.manager, AUDIT_EVENT.INVOICE_CREATE_REJECTED, {
            merchantId: req.user.sub,
            reason: 'invalid_payload',
            details: { actor: 'merchant' },
          });
        } catch {
          Logger.error('Could not record invalid invoice payload', 'InvoiceValidationFilter');
        }
      }
      if (/^\/api\/public\/[^/]+\/charge\/?$/i.test(req.path)) {
        await auditRejectedCharge(this.db, req.params.token, 'invalid_payload');
      }
    }
    http.getResponse().status(400).json(result);
  }
}
