import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';
import { AccessLevel, AiProfile, DataCategory } from './ai-access.model';

/** One row per AI profile: behaviour and limits. No secrets here (provider keys live in ai_provider_configs). */
@Entity('ai_profile_settings')
@Index('uq_ai_profile_settings_profile', ['profile'], { unique: true, where: 'deleted_at IS NULL' })
export class AiProfileSettings extends AppBaseEntity {
  @Column({ type: 'varchar', length: 24 }) profile: AiProfile;
  @Column({ type: 'boolean', default: true }) enabled: boolean;
  /** off → the profile answers without any data tools */
  @Column({ type: 'boolean', default: true }) dataAccessEnabled: boolean;
  /** deepseek | anthropic */
  @Column({ type: 'varchar', length: 24, default: 'deepseek' }) provider: string;
  @Column({ type: 'varchar', length: 80, nullable: true }) model: string | null;
  /** extra instructions of the centre; the security rules are added by the server and cannot be overridden */
  @Column({ type: 'text', nullable: true }) systemPrompt: string | null;
  /** auto | ru | kk | en */
  @Column({ type: 'varchar', length: 8, default: 'auto' }) language: string;
  /** friendly | formal | brief */
  @Column({ type: 'varchar', length: 16, default: 'friendly' }) style: string;
  @Column({ type: 'int', default: 800 }) maxAnswerTokens: number;
  @Column({ type: 'int', default: 20 }) maxRecords: number;
  @Column({ type: 'int', default: 6 }) maxToolCalls: number;
  /** chat requests per user per day */
  @Column({ type: 'int', default: 100 }) dailyRequestLimit: number;
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 2 }) dailyBudgetUsd: string;
  /** null = every tool the permissions allow */
  @Column({ type: 'jsonb', nullable: true }) allowedTools: string[] | null;
}

@Entity('ai_data_permissions')
@Index('uq_ai_data_permissions', ['profile', 'category'], { unique: true })
export class AiDataPermission extends AppBaseEntity {
  @Column({ type: 'varchar', length: 24 }) profile: AiProfile;
  @Column({ type: 'varchar', length: 32 }) category: DataCategory;
  @Column({ type: 'varchar', length: 16 }) level: AccessLevel;
}

/** Single row: platform-wide switches. */
@Entity('ai_global_settings')
export class AiGlobalSettings extends AppBaseEntity {
  /** off → no AI profile answers at all */
  @Column({ type: 'boolean', default: true }) aiEnabled: boolean;
  /** off → no profile may call data tools */
  @Column({ type: 'boolean', default: true }) dataAccessEnabled: boolean;
}

/** Who asked which tool for which data, and whether it was allowed. No answers, no personal data, no keys. */
@Entity('ai_data_access_log')
@Index('idx_ai_data_access_log_created', ['createdAt'])
export class AiDataAccessLog {
  @PrimaryGeneratedColumn('uuid') id: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @Column({ type: 'varchar', length: 24 }) profile: string;
  @Column({ type: 'uuid', nullable: true }) userId: string | null;
  /** chat | test | whatsapp */
  @Column({ type: 'varchar', length: 16 }) source: string;
  @Column({ type: 'varchar', length: 64 }) tool: string;
  @Column({ type: 'varchar', length: 32, nullable: true }) category: string | null;
  @Column({ type: 'varchar', length: 16, nullable: true }) level: string | null;
  @Column({ type: 'int', default: 0 }) records: number;
  @Column({ type: 'boolean' }) allowed: boolean;
  @Column({ type: 'varchar', length: 200, nullable: true }) reason: string | null;
  @Column({ type: 'int', default: 0 }) durationMs: number;
  /** argument names and non-personal values only (ids, numbers, dates); free text is replaced */
  @Column({ type: 'jsonb', nullable: true }) args: Record<string, unknown> | null;
  /** groups the calls of one chat request */
  @Column({ type: 'uuid', nullable: true }) requestId: string | null;
}
