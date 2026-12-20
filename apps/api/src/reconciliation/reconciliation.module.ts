// nexxo-fp: 5a8aabf1
import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';

import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationRepository } from './reconciliation.repository';

@Module({
  imports: [AuthModule],
  controllers: [ReconciliationController],
  providers: [ReconciliationRepository],
})
export class ReconciliationModule {}
