// nexxo-fp: 83d2b12d
import { Controller, Get, UseGuards } from '@nestjs/common';

import type { RequestIdentity } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import { ReconciliationRepository } from './reconciliation.repository';

@Controller('reconciliations')
@UseGuards(JwtAuthGuard)
export class ReconciliationController {
  constructor(private readonly reads: ReconciliationRepository) {}
  @Get()
  list(@CurrentUser() user: RequestIdentity) {
    return this.reads.forMerchant(user.sub);
  }
}
