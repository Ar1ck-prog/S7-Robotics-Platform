import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { AiProvider } from './ai-provider-config.entity';

/** Per-call metadata only; prompts, completions and credentials are never retained. */
@Entity('ai_usage')
@Index('idx_ai_usage_provider_created_at', ['provider', 'createdAt'])
export class AiUsage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'enum', enum: AiProvider, enumName: 'ai_provider' }) provider: AiProvider;
  @Column({ type: 'varchar', length: 120, nullable: true }) model: string | null;
  @Column({ type: 'varchar', length: 80 }) operation: string;
  @Column({ type: 'int', default: 0 }) inputTokens: number;
  @Column({ type: 'int', default: 0 }) outputTokens: number;
  @Column({ type: 'numeric', precision: 12, scale: 6, default: 0 }) estimatedCostUsd: string;
  @Column({ type: 'boolean', default: true }) succeeded: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
