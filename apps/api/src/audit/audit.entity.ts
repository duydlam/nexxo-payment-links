// nexxo-fp: 6e91a376
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('audit_events')
export class AuditEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' }) id!: string;
  @Column('text') event!: string;
  @Column('uuid', { nullable: true }) invoice_id!: string | null;
  @Column('uuid', { nullable: true }) merchant_id!: string | null;
  @Column('uuid', { nullable: true }) attempt_id!: string | null;
  @Column('text', { nullable: true }) reason!: string | null;
  @Column('jsonb') details!: object;
}
