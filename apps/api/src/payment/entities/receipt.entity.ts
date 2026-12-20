// nexxo-fp: 969fb644
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { PaymentOutcome } from '../payment.types';

@Entity({ name: 'receipts' })
export class PaymentReceiptEntity {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'receipt_sequence' }) receipt_sequence!: string;
  @Column('uuid') attempt_id!: string;
  @Column('text') transaction_id!: string;
  @Column('text') outcome!: PaymentOutcome;
  @Column('timestamptz') received_at!: Date;
  @Column('timestamptz', { nullable: true }) processed_at!: Date | null;
}
