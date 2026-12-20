// nexxo-fp: 12d2ad0b
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { MerchantEntity } from '../entities/merchant.entity';

@Injectable()
export class MerchantRepository {
  constructor(
    @InjectRepository(MerchantEntity) private readonly merchants: Repository<MerchantEntity>,
  ) {}
  readonly findByEmail = (email: string) => {
    return this.merchants.findOne({
      where: { email },
      select: { id: true, email: true, displayName: true, passwordHash: true },
    });
  };

  readonly findById = (id: string) => {
    return this.merchants.findOne({
      where: { id },
      select: { id: true, email: true, displayName: true },
    });
  };

  readonly createIfAbsent = async (
    merchant: Pick<MerchantEntity, 'id' | 'email' | 'displayName'>,
    passwordHash: string,
  ): Promise<boolean> => {
    const result = await this.merchants
      .createQueryBuilder()
      .insert()
      .values({ ...merchant, passwordHash })
      .orIgnore()
      .updateEntity(false)
      .returning(['id'])
      .execute();
    return result.raw.length === 1;
  };
}
