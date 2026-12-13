import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';

export enum AiProvider {
  ANTHROPIC = 'anthropic',
  DEEPSEEK = 'deepseek',
}

/** AES-256-GCM fields are select:false and must never be returned or audited. */
@Entity('ai_provider_configs')
@Index('uq_ai_provider_configs_provider', ['provider'], { unique: true, where: 'deleted_at IS NULL' })
export class AiProviderConfig extends AppBaseEntity {
  @Column({ type: 'enum', enum: AiProvider, enumName: 'ai_provider' }) provider: AiProvider;
  @Column({ type: 'varchar', length: 120, nullable: true }) model: string | null;
  @Column({ type: 'boolean', default: false }) enabled: boolean;
  @Column({ type: 'text', select: false, nullable: true }) secretCiphertext: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) secretIv: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) secretTag: string | null;
  @Column({ type: 'smallint', default: 1 }) secretVersion: number;
  @Column({ type: 'timestamptz', nullable: true }) lastCheckedAt: Date | null;
  @Column({ type: 'varchar', length: 300, nullable: true }) lastError: string | null;
}
