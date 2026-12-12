import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';
import { User } from '../users/user.entity';

export enum LeadStatus {
  NEW = 'new',
  CONTACTED = 'contacted',
  TRIAL = 'trial',
  CONTRACT = 'contract',
  REJECTED = 'rejected',
}

/** Enquiry: from the site, a call, Instagram or parent self-registration. Funnel: new → contacted → trial → contract / rejected. */
@Entity('leads')
@Index(['status', 'createdAt'])
export class Lead extends AppBaseEntity {
  /** Branch that owns this enquiry; nullable for historical/unassigned leads. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 160 })
  name: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  phone: string;

  @Column({ type: 'varchar', length: 160, nullable: true })
  childName: string | null;

  @Column({ type: 'smallint', nullable: true })
  childAge: number | null;

  /** «Сайт», «Instagram», «Звонок», «Рекомендация», «Регистрация в приложении»… */
  @Column({ type: 'varchar', length: 60, default: 'Другое' })
  source: string;

  @Column({ type: 'enum', enum: LeadStatus, enumName: 'lead_status', default: LeadStatus.NEW })
  status: LeadStatus;

  @Column({ type: 'uuid', nullable: true })
  responsibleId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'responsible_id' })
  responsible?: User | null;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  /** Trial lesson booked for this lead. */
  @Column({ type: 'uuid', nullable: true })
  trialLessonId: string | null;

  /** Parent account (self-registration or after conversion). */
  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'uuid', nullable: true })
  studentId: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  rejectReason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  statusChangedAt: Date | null;
}
