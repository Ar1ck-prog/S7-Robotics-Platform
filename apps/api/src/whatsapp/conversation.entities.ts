import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';

/**
 * External WhatsApp dialogues. Deliberately separate from the internal staff chat (`chat/*`):
 * customers are not users, have no permissions and never see internal data.
 */

export enum ConversationMode {
  /** AI replies are sent without a human (only when the global auto-send switch is on as well) */
  AUTO = 'auto',
  /** AI writes drafts, an administrator approves each one (default) */
  APPROVAL = 'approval',
  /** only people write; pending AI drafts are cancelled */
  MANUAL = 'manual',
}

export enum MessageDirection {
  IN = 'in',
  OUT = 'out',
}

export enum MessageAuthor {
  CUSTOMER = 'customer',
  AI = 'ai',
  ADMIN = 'admin',
  SYSTEM = 'system',
}

export enum MessageStatus {
  /** inbound message stored */
  RECEIVED = 'received',
  /** AI draft waiting for an administrator */
  DRAFT = 'draft',
  /** approved / written, waiting for the sender job */
  QUEUED = 'queued',
  /** the sender job claimed it and is calling Meta */
  SENDING = 'sending',
  /** Meta accepted the request (wamid known), delivery comes by webhook */
  ACCEPTED = 'accepted',
  SENT = 'sent',
  DELIVERED = 'delivered',
  READ = 'read',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

@Entity('wa_conversations')
@Index('uq_wa_conversations_wa_id', ['waId'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_wa_conversations_last_message', ['lastMessageAt'])
export class WaConversation extends AppBaseEntity {
  /** WhatsApp user id (digits of the phone, as Meta sends it) */
  @Column({ type: 'varchar', length: 32 }) waId: string;
  /** +7XXXXXXXXXX when it is a Kazakhstan number, otherwise +<digits> */
  @Column({ type: 'varchar', length: 20 }) phone: string;
  /** WhatsApp profile name as the customer set it — not verified */
  @Column({ type: 'varchar', length: 160, nullable: true }) profileName: string | null;
  @Column({ type: 'enum', enum: ConversationMode, enumName: 'wa_conversation_mode', default: ConversationMode.APPROVAL }) mode: ConversationMode;
  /** bumped on every mode change; jobs compare it before sending */
  @Column({ type: 'int', default: 0 }) modeRevision: number;
  @Column({ type: 'boolean', default: false }) archived: boolean;
  /** the AI handed the dialogue over (no reliable answer, budget, error…) */
  @Column({ type: 'boolean', default: false }) needsHuman: boolean;
  @Column({ type: 'varchar', length: 200, nullable: true }) handoffReason: string | null;
  /** last customer message: opens the 24-hour customer service window */
  @Column({ type: 'timestamptz', nullable: true }) lastInboundAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) lastMessageAt: Date | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) lastMessagePreview: string | null;
  @Column({ type: 'int', default: 0 }) unreadCount: number;
  /** language the AI detected last: ru | kk | en */
  @Column({ type: 'varchar', length: 8, nullable: true }) language: string | null;
  @Column({ type: 'uuid', nullable: true }) leadId: string | null;
  @Column({ type: 'uuid', nullable: true }) assignedToId: string | null;
}

@Entity('wa_messages')
@Index('uq_wa_messages_wamid', ['wamid'], { unique: true, where: 'wamid IS NOT NULL' })
@Index('idx_wa_messages_conversation_created', ['conversationId', 'createdAt'])
@Index('idx_wa_messages_status', ['status'])
export class WaMessage extends AppBaseEntity {
  @Column({ type: 'uuid' }) conversationId: string;
  @ManyToOne(() => WaConversation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversation_id' })
  conversation?: WaConversation;
  @Column({ type: 'enum', enum: MessageDirection, enumName: 'wa_message_direction' }) direction: MessageDirection;
  @Column({ type: 'enum', enum: MessageAuthor, enumName: 'wa_message_author' }) author: MessageAuthor;
  @Column({ type: 'uuid', nullable: true }) authorUserId: string | null;
  /** Meta message id (wamid…); null until Meta accepted an outgoing message */
  @Column({ type: 'varchar', length: 160, nullable: true }) wamid: string | null;
  /** text | image | audio | video | document | sticker | location | contacts | interactive | button | reaction | template | unsupported */
  @Column({ type: 'varchar', length: 24 }) type: string;
  @Column({ type: 'text', nullable: true }) body: string | null;
  /** media metadata only (id, mime_type, sha256, caption, filename): the bytes are never stored */
  @Column({ type: 'jsonb', nullable: true }) media: Record<string, unknown> | null;
  @Column({ type: 'jsonb', nullable: true }) template: { name: string; language: string; params: string[] } | null;
  @Column({ type: 'enum', enum: MessageStatus, enumName: 'wa_message_status' }) status: MessageStatus;
  /** conversation mode revision when an AI draft was made */
  @Column({ type: 'int', nullable: true }) modeRevision: number | null;
  @Column({ type: 'uuid', nullable: true }) approvedById: string | null;
  @Column({ type: 'timestamptz', nullable: true }) approvedAt: Date | null;
  @Column({ type: 'int', default: 0 }) attempts: number;
  @Column({ type: 'varchar', length: 40, nullable: true }) errorCode: string | null;
  @Column({ type: 'varchar', length: 300, nullable: true }) errorMessage: string | null;
  /** time the customer sent it (Meta timestamp) or Meta accepted ours */
  @Column({ type: 'timestamptz', nullable: true }) sentAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) deliveredAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) readAt: Date | null;
  /** AI: knowledge items it relied on, handoff decision — for the reviewer, never sent */
  @Column({ type: 'jsonb', nullable: true }) aiMeta: Record<string, unknown> | null;
}

/** Single row: behaviour of the external AI administrator. No secrets here (they live in ai_provider_configs). */
@Entity('wa_ai_settings')
export class WaAiSettings extends AppBaseEntity {
  /** global kill switch: off → the AI writes nothing at all */
  @Column({ type: 'boolean', default: false }) aiEnabled: boolean;
  /** second switch for AUTO conversations: off → AUTO behaves as APPROVAL */
  @Column({ type: 'boolean', default: false }) autoSendEnabled: boolean;
  @Column({ type: 'enum', enum: ConversationMode, enumName: 'wa_conversation_mode', default: ConversationMode.APPROVAL }) defaultMode: ConversationMode;
  @Column({ type: 'varchar', length: 80, default: 'deepseek-chat' }) model: string;
  /** tone and extra rules written by the administrators (no facts: facts go to the knowledge base) */
  @Column({ type: 'text', nullable: true }) persona: string | null;
  /** include courses, branches and group schedule/free places from the CRM automatically */
  @Column({ type: 'boolean', default: true }) publishCatalog: boolean;
  @Column({ type: 'boolean', default: true }) createLeads: boolean;
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 1 }) dailyBudgetUsd: string;
  @Column({ type: 'int', default: 6 }) maxRepliesPerHour: number;
  @Column({ type: 'int', default: 180 }) retentionDays: number;
}

export enum KnowledgeKind {
  DIRECTION = 'direction',
  METHODOLOGY = 'methodology',
  AGE = 'age',
  PRICE = 'price',
  SCHEDULE = 'schedule',
  ADDRESS = 'address',
  CONTACT = 'contact',
  FAQ = 'faq',
  OTHER = 'other',
}

/** Public knowledge for external customers. Only published items ever reach the model. */
@Entity('wa_knowledge_items')
export class WaKnowledgeItem extends AppBaseEntity {
  @Column({ type: 'enum', enum: KnowledgeKind, enumName: 'wa_knowledge_kind' }) kind: KnowledgeKind;
  @Column({ type: 'varchar', length: 160 }) title: string;
  @Column({ type: 'text' }) content: string;
  /** ru | kk | en | any */
  @Column({ type: 'varchar', length: 8, default: 'any' }) lang: string;
  @Column({ type: 'boolean', default: true }) published: boolean;
  @Column({ type: 'int', default: 0 }) sort: number;
  @Column({ type: 'uuid', nullable: true }) updatedById: string | null;
}
