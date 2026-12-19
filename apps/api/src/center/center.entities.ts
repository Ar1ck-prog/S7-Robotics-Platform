import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';
import type { Relation as Rel } from 'typeorm';
import type { Program } from '../methodology/methodology.entities';
import { User } from '../users/user.entity';

@Entity('branches')
export class Branch extends AppBaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}

/** Direction + level, e.g. "LEGO A", "Arduino". */
@Entity('courses')
export class Course extends AppBaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 60 })
  direction: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  level: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'int', nullable: true })
  ageFrom: number | null;

  @Column({ type: 'int', nullable: true })
  ageTo: number | null;

  /** UI accent (hex) for calendars and chips. */
  @Column({ type: 'varchar', length: 9, default: '#1E9BE6' })
  color: string;

  @Column({ type: 'uuid', nullable: true })
  defaultProgramId: string | null;

  // string target avoids a circular import with methodology.entities
  @ManyToOne('Program', { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'default_program_id', foreignKeyConstraintName: 'FK_courses_default_program' })
  defaultProgram?: Rel<Program> | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}

export enum GroupStatus {
  RECRUITING = 'recruiting',
  ACTIVE = 'active',
  PAUSED = 'paused',
  ARCHIVED = 'archived',
}

export interface ScheduleSlot {
  /** ISO weekday 1 = Mon … 7 = Sun */
  weekday: number;
  /** "HH:mm" local center time */
  startTime: string;
  durationMin: number;
}

@Entity('groups')
export class Group extends AppBaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Index()
  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => Course)
  @JoinColumn({ name: 'course_id' })
  course: Course;

  @Index()
  @Column({ type: 'uuid' })
  branchId: string;

  @ManyToOne(() => Branch)
  @JoinColumn({ name: 'branch_id' })
  branch: Branch;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  mentorId: string | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'mentor_id' })
  mentor: User | null;

  /**
   * Methodology program chosen by the admin for this group.
   * The n-th held lesson of the group automatically gets lesson n of the program.
   */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  programId: string | null;

  @ManyToOne('Program', { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'program_id', foreignKeyConstraintName: 'FK_groups_program' })
  program?: Rel<Program> | null;

  /** Program lesson number the group starts from (e.g. a group continuing mid-program). */
  @Column({ type: 'int', default: 1 })
  programStartNumber: number;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  schedule: ScheduleSlot[];

  @Column({ type: 'varchar', length: 60, nullable: true })
  room: string | null;

  /** Centre rule: at most 5 children per group (admins may change it per group). */
  @Column({ type: 'int', default: 5 })
  capacity: number;

  @Column({ type: 'enum', enum: GroupStatus, enumName: 'group_status', default: GroupStatus.ACTIVE })
  status: GroupStatus;

  @Column({ type: 'date', nullable: true })
  startDate: string | null;

  @Column({ type: 'date', nullable: true })
  endDate: string | null;

  @OneToMany(() => GroupEnrollment, (e) => e.group)
  enrollments: GroupEnrollment[];
}

export enum StudentStatus {
  TRIAL = 'trial',
  ACTIVE = 'active',
  PAUSED = 'paused',
  LEFT = 'left',
}

/** A child. Has NO account — linked to one or two parents. */
@Entity('students')
export class Student extends AppBaseEntity {
  @Column({ type:'timestamptz', nullable:true, select:false })
  trialAt: Date | null;

  @Column({ type:'uuid', nullable:true, select:false })
  trialMentorId: string | null;

  @Column({ type:'uuid', nullable:true, select:false })
  trialLessonId: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true, select: false })
  phone: string | null;

  /** Explicit ownership for branch-scoped access. Nullable for legacy rows until assigned. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 160 })
  fullName: string;

  @Column({ type: 'date', nullable: true })
  birthDate: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  photoKey: string | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  school: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'enum', enum: StudentStatus, enumName: 'student_status', default: StudentStatus.ACTIVE })
  status: StudentStatus;

  @OneToMany(() => ParentStudent, (ps) => ps.student)
  parents: ParentStudent[];

  @OneToMany(() => GroupEnrollment, (e) => e.student)
  enrollments: GroupEnrollment[];
}

export enum Relation {
  MOTHER = 'mother',
  FATHER = 'father',
  GUARDIAN = 'guardian',
  OTHER = 'other',
}

@Entity('parent_students')
@Index(['parentId', 'studentId'], { unique: true, where: 'deleted_at IS NULL' })
export class ParentStudent extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  parentId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'parent_id' })
  parent: User;

  @Index()
  @Column({ type: 'uuid' })
  studentId: string;

  @ManyToOne(() => Student, (s) => s.parents)
  @JoinColumn({ name: 'student_id' })
  student: Student;

  @Column({ type: 'enum', enum: Relation, enumName: 'parent_relation', default: Relation.MOTHER })
  relation: Relation;

  @Column({ type: 'boolean', default: true })
  isPrimary: boolean;
}

/** Child in a group for a period — history of transfers is kept. */
@Entity('group_enrollments')
@Index(['groupId', 'studentId'])
export class GroupEnrollment extends AppBaseEntity {
  @Column({ type: 'uuid' })
  groupId: string;

  @ManyToOne(() => Group, (g) => g.enrollments)
  @JoinColumn({ name: 'group_id' })
  group: Group;

  @Index()
  @Column({ type: 'uuid' })
  studentId: string;

  @ManyToOne(() => Student, (s) => s.enrollments)
  @JoinColumn({ name: 'student_id' })
  student: Student;

  @Column({ type: 'date' })
  startDate: string;

  /** null = currently in the group */
  @Column({ type: 'date', nullable: true })
  endDate: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  endReason: string | null;

  /**
   * The child's own place in the group's program: their lesson at a session = the session's program number + shift.
   * 0 = in step with the group; −11 = a newcomer who started from lesson 1 while the group was at 12.
   * Set by the mentor on the lesson screen; absences do not change it (the group's numbering does not wait either).
   */
  @Column({ type: 'int', default: 0 })
  programShift: number;
}

export enum LessonStatus {
  PLANNED = 'planned',
  DONE = 'done',
  CANCELLED = 'cancelled',
}

/** A concrete class session. */
@Entity('lessons')
@Index(['groupId', 'startsAt'])
export class Lesson extends AppBaseEntity {
  @Column({ type: 'uuid' })
  groupId: string;

  @ManyToOne(() => Group)
  @JoinColumn({ name: 'group_id' })
  group: Group;

  @Index()
  @Column({ type: 'timestamptz' })
  startsAt: Date;

  @Column({ type: 'timestamptz' })
  endsAt: Date;

  @Column({ type: 'enum', enum: LessonStatus, enumName: 'lesson_status', default: LessonStatus.PLANNED })
  status: LessonStatus;

  /** Actual mentor (differs from group mentor on substitution). */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  mentorId: string | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'mentor_id' })
  mentor: User | null;

  /**
   * Position in the program: n-th non-cancelled lesson of the group (+ programStartNumber − 1).
   * Recomputed when lessons are cancelled/restored/rescheduled, so methodology always follows the real order.
   */
  @Column({ type: 'int', nullable: true })
  programNumber: number | null;

  /**
   * Program lesson the mentor/admin chose to teach at this session instead of the scheduled one
   * («11 is weak — today we do 12»). The following sessions continue from it (13, 14, …).
   */
  @Column({ type: 'int', nullable: true })
  programNumberManual: number | null;

  /** Set when the lesson was moved; keeps the original slot for history. */
  @Column({ type: 'timestamptz', nullable: true })
  originalStartsAt: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  cancelReason: string | null;

  /** Cancelled by the center (always credited to parents) vs. other reasons. */
  @Column({ type: 'boolean', default: false })
  cancelledByCenter: boolean;

  @Column({ type: 'varchar', length: 60, nullable: true })
  room: string | null;

  /** When mentor "released" methodology notification was sent (12 h before by default). */
  @Column({ type: 'timestamptz', nullable: true })
  methodologyNotifiedAt: Date | null;

  /** Feedback sent to parents. */
  @Column({ type: 'timestamptz', nullable: true })
  feedbackSentAt: Date | null;
}
