// nexxo-fp: 83d2b12d
import { Query, Res, Controller, Get, UseGuards } from '@nestjs/common';

import type { ServerResponse } from 'node:http';
import { MerchantPage, sendPage } from '../persistence/merchant-page';
import type { RequestIdentity } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import { ReconciliationRepository } from './reconciliation.repository';

@Controller('reconciliations')
@UseGuards(JwtAuthGuard)
export class ReconciliationController {
  constructor(private readonly reads: ReconciliationRepository) {}
  @Get()
  async list(
    @CurrentUser() user: RequestIdentity,
    @Query() page: MerchantPage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    return sendPage(response, await this.reads.forMerchant(user.sub, page.after));
  }
}
