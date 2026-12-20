// nexxo-fp: 0bf7a517
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'reconciliations' })
export class PaymentReconciliationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') attempt_id!: string;
  @Column('text') transaction_id!: string;
  @Column('text') reason!: string;
  @Column('timestamptz') created_at!: Date;
}
