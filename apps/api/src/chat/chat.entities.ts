import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';
import { User } from '../users/user.entity';

export enum ThreadKind {
  /** parent ↔ mentor about one child */
  MENTOR = 'mentor',
  /** parent ↔ administration (all admins answer) */
  ADMIN = 'admin',
}

/**
 * One conversation. Uniqueness: (parent, mentor, student) for mentor threads and (parent) for admin threads.
 * Admins can read every thread; they become participants when they first write or open one.
 */
@Entity('chat_threads')
@Index(['parentId', 'mentorId', 'studentId'], { unique: true, where: `kind = 'mentor' AND deleted_at IS NULL` })
@Index(['parentId'], { unique: true, where: `kind = 'admin' AND deleted_at IS NULL` })
export class ChatThread extends AppBaseEntity {
  @Column({ type: 'enum', enum: ThreadKind, enumName: 'chat_thread_kind' })
  kind: ThreadKind;

  @Column({ type: 'uuid' })
  parentId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'parent_id', foreignKeyConstraintName: 'FK_chat_threads_parent' })
  parent: User;

  @Column({ type: 'uuid', nullable: true })
  mentorId: string | null;

  @Column({ type: 'uuid', nullable: true })
  studentId: string | null;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  lastMessageAt: Date | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  lastMessagePreview: string | null;

  @Column({ type: 'uuid', nullable: true })
  lastAuthorId: string | null;
}

@Entity('chat_participants')
@Index(['threadId', 'userId'], { unique: true })
export class ChatParticipant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  threadId: string;

  @ManyToOne(() => ChatThread, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'thread_id', foreignKeyConstraintName: 'FK_chat_participants_thread' })
  thread: ChatThread;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastReadAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

export interface ChatAttachment {
  key: string;
  kind: 'image' | 'file';
  name: string;
  size: number;
  contentType: string;
}

@Entity('messages')
@Index(['threadId', 'createdAt'])
export class Message extends AppBaseEntity {
  @Column({ type: 'uuid' })
  threadId: string;

  @ManyToOne(() => ChatThread, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'thread_id', foreignKeyConstraintName: 'FK_messages_thread' })
  thread: ChatThread;

  @Column({ type: 'uuid' })
  authorId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'author_id', foreignKeyConstraintName: 'FK_messages_author' })
  author: User;

  @Column({ type: 'text', default: '' })
  text: string;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  attachments: ChatAttachment[];
}
