// nexxo-fp: b3246c6e
import { ArgumentsHost, BadRequestException, Catch, type ExceptionFilter } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { isPublicToken } from './merchant/public-token';
import { audit } from './shared';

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
      if (/^\/api\/invoices\/?$/i.test(req.path) && req.user)
        await audit(this.db.manager, 'INVOICE_CREATE_REJECTED', {
          merchantId: req.user.sub,
          reason: 'invalid_payload',
          details: { actor: 'merchant' },
        });
      if (/^\/api\/public\/[^/]+\/charge\/?$/i.test(req.path)) {
        const token = req.params.token;
        const [invoice] =
          token && isPublicToken(token)
            ? await this.db.query(
                'SELECT id,merchant_id,amount,currency FROM invoices WHERE token=$1',
                [token],
              )
            : [];
        await audit(this.db.manager, 'PAYMENT_REJECTED', {
          invoiceId: invoice?.id,
          merchantId: invoice?.merchant_id,
          reason: 'invalid_payload',
          details: {
            actor: 'payer',
            amount: invoice?.amount,
            currency: invoice?.currency,
          },
        });
      }
    }
    http.getResponse().status(400).json(result);
  }
}
