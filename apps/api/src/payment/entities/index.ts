// nexxo-fp: 89fcddbf
import type { AttemptStatus, PaymentOutcome } from '../payment.types';
import { Column, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'attempts' })
export class PaymentAttemptEntity {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') invoice_id!: string;
  @Column('text') reference!: string;
  @Column('text') method!: string;
  @Column('text') outcome!: PaymentOutcome;
  @Column('text') status!: AttemptStatus;
  @Column('timestamptz') created_at!: Date;
  @Column('timestamptz') due_at!: Date;
  @Column('timestamptz') timeout_at!: Date;
  @Column('text', { nullable: true }) transaction_id!: string | null;
  @Column('timestamptz', { nullable: true }) finished_at!: Date | null;
}

@Entity({ name: 'outbox' })
export class PaymentOutboxEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') attempt_id!: string;
  @Column('text') kind!: string;
  @Column('text') status!: string;
  @Column('timestamptz') due_at!: Date;
  @Column('uuid', { nullable: true }) claim_id!: string | null;
  @Column('timestamptz', { nullable: true }) locked_until!: Date | null;
  @Column('integer') retries!: number;
  @Column('text', { nullable: true }) last_error!: string | null;
  @Column('timestamptz', { nullable: true }) failed_at!: Date | null;
  @Column('integer') recoveries!: number;
  @Column('timestamptz', { nullable: true }) recover_at!: Date | null;
}

@Entity({ name: 'receipts' })
export class PaymentReceiptEntity {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'receipt_sequence' }) receipt_sequence!: string;
  @Column('uuid') attempt_id!: string;
  @Column('text') transaction_id!: string;
  @Column('text') outcome!: PaymentOutcome;
  @Column('timestamptz') received_at!: Date;
  @Column('timestamptz', { nullable: true }) processed_at!: Date | null;
}

@Entity({ name: 'reconciliations' })
export class PaymentReconciliationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') attempt_id!: string;
  @Column('text') transaction_id!: string;
  @Column('text') reason!: string;
  @Column('timestamptz') created_at!: Date;
}

@Entity('mock_charges')
export class MockChargeEntity {
  @PrimaryColumn('uuid') attempt_id!: string;
  @Column('text') transaction_id!: string;
  @Column('text') outcome!: PaymentOutcome;
}

export const paymentEntities = [
  MockChargeEntity,
  PaymentAttemptEntity,
  PaymentOutboxEntity,
  PaymentReceiptEntity,
  PaymentReconciliationEntity,
] as const;
