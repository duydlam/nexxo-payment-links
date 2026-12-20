// nexxo-fp: f135ed1d
import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('request_keys')
export class RequestKeyEntity {
  @PrimaryColumn('text') hash!: string;
  @Column('text') scope!: string;
  @Column('text') payload_hash!: string;
  @Column('uuid', { nullable: true }) result_id!: string | null;
  @Column('text', { nullable: true }) rejection!: string | null;
}
