// nexxo-fp: 12d2ad0b
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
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
    email: string,
    displayName: string,
    passwordHash: string,
    manager: EntityManager,
  ) => {
    // Only this statement's own insert may issue a session. A conflict returns no row.
    const result = await manager
      .getRepository(MerchantEntity)
      .createQueryBuilder()
      .insert()
      .values({ email, displayName, passwordHash })
      .orIgnore()
      .updateEntity(false)
      .returning(['id'])
      .execute();
    const row: { id: string } | undefined = result.raw[0];
    return row ? { id: row.id, email, displayName } : null;
  };
}
