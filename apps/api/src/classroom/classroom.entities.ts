import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity, numericTransformer } from '../common/entities/base.entity';

/**
 * What a tablet shows right now. Kept on the tablet row, so a tablet that reconnects
 * (Wi-Fi drop, screen off) returns straight to the mentor's current screen.
 */
export type TabletScreen =
  | { type: 'idle' }
  | { type: 'message'; text: string }
  | { type: 'link'; url: string; title: string }
  | { type: 'app'; app: string; title: string }
  | {
      type: 'material';
      source: 'methodology' | 'upload';
      /** methodology material id or classroom file id */
      id: string;
      title: string;
      kind: 'document' | 'image' | 'video';
      page: number;
      /** group lesson that unlocked the methodology for the mentor (null for admins and uploads) */
      groupLessonId: string | null;
      /** who opened it: goes into the watermark */
      by: string;
    };

/** The class countdown. It lives next to the screen: a slide, WeDo or «waiting» may be on while it runs. */
export interface TabletTimer {
  startedAt: string;
  seconds: number;
}

export type ScreenWithMeta = TabletScreen & { at: string; seq: number; timer?: TabletTimer };

/** One tablet of the centre's classroom. It signs in once with a pairing code and keeps a device token. */
@Entity('class_tablets')
export class ClassTablet extends AppBaseEntity {
  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;

  /** sha256 of the long-lived device token; null — tablet not paired */
  @Index({ unique: true, where: 'token_hash IS NOT NULL' })
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  tokenHash: string | null;

  /** sha256 of the 6-digit pairing code, valid until pairCodeExpiresAt */
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  pairCodeHash: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pairCodeExpiresAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  pairedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt: Date | null;

  @Column({ type: 'jsonb', default: () => `'{"type":"idle","at":"","seq":0}'::jsonb` })
  screen: ScreenWithMeta;

  /** the mentor who took the tablet for a lesson; only their commands reach it until heldUntil */
  @Column({ type: 'uuid', nullable: true })
  heldById: string | null;

  @Column({ type: 'uuid', nullable: true })
  heldGroupId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  heldUntil: Date | null;
}

export enum ClassFileStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  READY = 'ready',
  FAILED = 'failed',
}

/**
 * A file the mentor uploads to show on the tablets (instruction, worksheet, picture, video).
 * Converted by the worker into watermarked pages / HLS exactly like methodology; the original never reaches a tablet.
 */
@Entity('class_files')
export class ClassFile extends AppBaseEntity {
  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'varchar', length: 20 })
  kind: 'document' | 'image' | 'video';

  @Column({ type: 'varchar', length: 255 })
  originalName: string;

  @Column({ type: 'varchar', length: 400 })
  originalKey: string;

  @Column({ type: 'varchar', length: 120 })
  mimeType: string;

  @Column({ type: 'bigint', transformer: numericTransformer })
  size: number;

  @Column({ type: 'varchar', length: 20, default: ClassFileStatus.PENDING })
  status: ClassFileStatus;

  @Column({ type: 'int', default: 0 })
  pages: number;

  @Column({ type: 'varchar', length: 400, nullable: true })
  outputPrefix: string | null;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @Index()
  @Column({ type: 'uuid' })
  uploadedById: string;
}
