// nexxo-fp: 655aa556
import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { PaymentOutcome } from '../payment.types';

@Entity('mock_charges')
export class MockChargeEntity {
  @PrimaryColumn('uuid') attempt_id!: string;
  @Column('text') transaction_id!: string;
  @Column('text') outcome!: PaymentOutcome;
}
