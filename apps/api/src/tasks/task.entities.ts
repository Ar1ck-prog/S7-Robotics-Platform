import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';
import { User } from '../users/user.entity';

export enum TaskStatus {
  NEW = 'new',
  IN_PROGRESS = 'in_progress',
  DONE = 'done',
}

export enum TaskPriority {
  LOW = 'low',
  NORMAL = 'normal',
  HIGH = 'high',
}

/** A task an admin gives to a mentor (or another admin), optionally about a group or a child. */
@Entity('tasks')
export class Task extends AppBaseEntity {
  @Column({type:'uuid',nullable:true})
  eventId: string | null;

  /** Branch scope; tasks without a related group remain unassigned until routed. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'created_by_id', foreignKeyConstraintName: 'FK_tasks_created_by' })
  createdBy: User;

  @Index()
  @Column({ type: 'uuid' })
  assigneeId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'assignee_id', foreignKeyConstraintName: 'FK_tasks_assignee' })
  assignee: User;

  @Index()
  @Column({ type: 'enum', enum: TaskStatus, enumName: 'task_status', default: TaskStatus.NEW })
  status: TaskStatus;

  @Column({ type: 'enum', enum: TaskPriority, enumName: 'task_priority', default: TaskPriority.NORMAL })
  priority: TaskPriority;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  dueAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  groupId: string | null;

  @Column({ type: 'uuid', nullable: true })
  studentId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  /** Reminders already sent: 'soon' (24 h before), 'overdue'. */
  @Column({ type: 'varchar', array: true, default: () => "'{}'" })
  remindersSent: string[];
}

@Entity('task_comments')
export class TaskComment extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  taskId: string;

  @ManyToOne(() => Task, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id', foreignKeyConstraintName: 'FK_task_comments_task' })
  task: Task;

  @Column({ type: 'uuid' })
  authorId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'author_id', foreignKeyConstraintName: 'FK_task_comments_author' })
  author: User;

  @Column({ type: 'text' })
  text: string;
}
