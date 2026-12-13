import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';
import { User } from '../users/user.entity';

export type NotificationType =
  | 'methodology.released'
  | 'methodology.suspicious'
  | 'feedback.sent'
  | 'attendance.absent'
  | 'task.assigned'
  | 'task.done'
  | 'task.due'
  | 'payment.reminder'
  | 'payment.overdue'
  | 'payment.received'
  | 'invoice.created'
  | 'lesson.cancelled'
  | 'lesson.moved'
  | 'contract.expiring'
  | 'lead.new'
  | 'money_watch.finding'
  | 'system';

/** In-app notification. External channels (Telegram/SMS) are delivered by the notifications queue. */
@Entity('notifications')
@Index(['userId', 'readAt'])
export class Notification extends AppBaseEntity {
  /** Optional branch scope for branch-admin notification isolation. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'varchar', length: 40 })
  type: NotificationType;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  body: string | null;

  /** In-app route to open, e.g. /mentor/lesson/:id */
  @Column({ type: 'varchar', length: 300, nullable: true })
  link: string | null;

  @Column({ type: 'jsonb', nullable: true })
  data: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;

  /** When an external delivery happened (or null if only in-app). */
  @Column({ type: 'timestamptz', nullable: true })
  deliveredAt: Date | null;

  /** Dedup key: same key for the same user is sent once (e.g. reminder:<invoiceId>:<days>). */
  @Index()
  @Column({ type: 'varchar', length: 160, nullable: true })
  dedupKey: string | null;
}
