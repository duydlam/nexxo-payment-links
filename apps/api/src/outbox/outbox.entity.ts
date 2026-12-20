// nexxo-fp: 01a75515
import type { OUTBOX_KIND, OUTBOX_STATUS } from './outbox.constants';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'outbox' })
export class PaymentOutboxEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') attempt_id!: string;
  @Column('text') kind!: (typeof OUTBOX_KIND)[keyof typeof OUTBOX_KIND];
  @Column('text') status!: (typeof OUTBOX_STATUS)[keyof typeof OUTBOX_STATUS];
  @Column('timestamptz') due_at!: Date;
  @Column('uuid', { nullable: true }) claim_id!: string | null;
  @Column('timestamptz', { nullable: true }) locked_until!: Date | null;
  @Column('integer') retries!: number;
  @Column('text', { nullable: true }) last_error!: string | null;
  @Column('timestamptz', { nullable: true }) failed_at!: Date | null;
  @Column('integer') recoveries!: number;
  @Column('timestamptz', { nullable: true }) recover_at!: Date | null;
}
