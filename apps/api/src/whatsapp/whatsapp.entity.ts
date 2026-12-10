import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';

/** One encrypted Cloud API connection per centre. Secrets are never selected by default. */
@Entity('whatsapp_integrations')
@Index('uq_whatsapp_integrations_active', ['active'], { unique: true, where: 'active = true AND deleted_at IS NULL' })
export class WhatsAppIntegration extends AppBaseEntity {
  @Column({ type: 'boolean', default: true }) active: boolean;
  @Column({ type: 'boolean', default: false }) enabled: boolean;
  @Column({ type: 'varchar', length: 120, nullable: true }) phoneNumberId: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) businessAccountId: string | null;
  @Column({ type: 'varchar', length: 24, default: 'v27.0' }) graphVersion: string;
  @Column({ type: 'text', select: false, nullable: true }) accessTokenCiphertext: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) accessTokenIv: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) accessTokenTag: string | null;
  @Column({ type: 'text', select: false, nullable: true }) appSecretCiphertext: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) appSecretIv: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) appSecretTag: string | null;
  @Column({ type: 'text', select: false, nullable: true }) verifyTokenCiphertext: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) verifyTokenIv: string | null;
  @Column({ type: 'varchar', length: 64, select: false, nullable: true }) verifyTokenTag: string | null;
  @Column({ type: 'timestamptz', nullable: true }) lastCheckedAt: Date | null;
  @Column({ type: 'varchar', length: 300, nullable: true }) lastError: string | null;
}

/** Durable idempotency ledger; payloads intentionally exclude tokens and media bytes. */
@Entity('whatsapp_webhook_events')
@Index('uq_whatsapp_webhook_events_key', ['eventKey'], { unique: true })
export class WhatsAppWebhookEvent extends AppBaseEntity {
  @Column({ type: 'varchar', length: 220 }) eventKey: string;
  @Column({ type: 'varchar', length: 80 }) eventType: string;
  @Column({ type: 'jsonb' }) payload: Record<string, unknown>;
  @Column({ type: 'timestamptz', nullable: true }) processedAt: Date | null;
  @Column({ type: 'varchar', length: 300, nullable: true }) processingError: string | null;
  @Column({ type: 'int', default: 0 }) attempts: number;
}
