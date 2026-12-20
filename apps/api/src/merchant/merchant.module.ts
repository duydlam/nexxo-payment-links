// nexxo-fp: c38557a3
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MerchantEntity } from './entities/merchant.entity';
import { MerchantRepository } from './repositories/merchant.repository';
@Module({
  imports: [TypeOrmModule.forFeature([MerchantEntity])],
  providers: [MerchantRepository],
  exports: [MerchantRepository],
})
export class MerchantModule {}
