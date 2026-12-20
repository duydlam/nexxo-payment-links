// nexxo-fp: 54d3eff1
import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { AttemptStatus, PaymentOutcome } from '../payment.types';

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
