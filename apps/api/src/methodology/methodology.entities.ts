import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany } from 'typeorm';
import { Course, Lesson } from '../center/center.entities';
import { AppBaseEntity, numericTransformer } from '../common/entities/base.entity';
import { User } from '../users/user.entity';

/** A course program: an ordered list of N methodology lessons (e.g. 96). Groups follow it lesson by lesson. */
@Entity('programs')
export class Program extends AppBaseEntity {
  @Column({ type: 'varchar', length: 160 })
  name: string;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  @ManyToOne(() => Course, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'course_id' })
  course: Course | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** One lesson a week: the next one opens every Saturday morning (see release.ts). */
  @Column({ type: 'boolean', default: false })
  weeklyRelease: boolean;

  @OneToMany(() => MethodologyLesson, (l) => l.program)
  lessons: MethodologyLesson[];
}

@Entity('skills')
export class Skill extends AppBaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  direction: string | null;
}

/** Text in both teaching languages. */
export interface Bilingual {
  kk: string;
  ru: string;
}

/** One quiz question for the class: 2–4 answers, `correct` is the index of the right one. */
export interface QuizQuestion {
  question: Bilingual;
  options: Bilingual[];
  correct: number;
  fact?: Bilingual;
}

export interface PlanStage {
  title: string;
  minutes: number;
  description?: string;
}

/** Lesson N of a program: what the mentor teaches and what parents later see. */
@Entity('methodology_lessons')
@Index(['programId', 'number'], { unique: true, where: 'deleted_at IS NULL' })
export class MethodologyLesson extends AppBaseEntity {
  @Column({ type: 'uuid' })
  programId: string;

  @ManyToOne(() => Program, (p) => p.lessons, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'program_id' })
  program: Program;

  @Column({ type: 'int' })
  number: number;

  @Column({ type: 'varchar', length: 200 })
  topic: string;

  @Column({ type: 'text', nullable: true })
  goals: string | null;

  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  skillIds: string[];

  @Column({ type: 'jsonb', default: () => "'[]'" })
  plan: PlanStage[];

  @Column({ type: 'text', nullable: true })
  equipment: string | null;

  /** Short text for parents: what the child did and learned. */
  @Column({ type: 'text', nullable: true })
  parentSummary: string | null;

  @Column({ type: 'text', nullable: true })
  homework: string | null;

  /** Quiz the mentor plays with the class on the projector (kk/ru). */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  quiz: QuizQuestion[];

  /** Hidden lessons are not shown to mentors (e.g. being reworked). */
  @Column({ type: 'boolean', default: false })
  isHidden: boolean;

  @OneToMany(() => Material, (m) => m.lesson)
  materials: Material[];
}

export enum MaterialKind {
  DOCUMENT = 'document',
  IMAGE = 'image',
  VIDEO = 'video',
}

export enum MaterialStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  READY = 'ready',
  FAILED = 'failed',
}

/** A file attached to a methodology lesson. The original is never shown to mentors — only converted pages / HLS. */
@Entity('materials')
export class Material extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => MethodologyLesson, (l) => l.materials, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lesson_id' })
  lesson: MethodologyLesson;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'enum', enum: MaterialKind, enumName: 'material_kind' })
  kind: MaterialKind;

  @Column({ type: 'varchar', length: 255 })
  originalName: string;

  @Column({ type: 'varchar', length: 400 })
  originalKey: string;

  @Column({ type: 'varchar', length: 120 })
  mimeType: string;

  @Column({ type: 'bigint', transformer: numericTransformer })
  size: number;

  /** Grows on each re-upload of the same material; old versions stay for history. */
  @Column({ type: 'int', default: 1 })
  version: number;

  @Column({ type: 'boolean', default: true })
  isCurrent: boolean;

  /** id of the first version — groups versions of one material */
  @Column({ type: 'uuid', nullable: true })
  rootId: string | null;

  @Column({ type: 'enum', enum: MaterialStatus, enumName: 'material_status', default: MaterialStatus.PENDING })
  status: MaterialStatus;

  @Column({ type: 'int', default: 0 })
  pages: number;

  /** Storage prefix of converted output: pages/1.webp… or hls/index.m3u8 */
  @Column({ type: 'varchar', length: 400, nullable: true })
  outputPrefix: string | null;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;

  @Column({ type: 'uuid', nullable: true })
  uploadedById: string | null;
}

/** Every page/segment a user opened. Used for the audit trail and the "too fast" alert. */
@Entity('material_views')
@Index(['userId', 'createdAt'])
export class MaterialView extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  materialId: string;

  @ManyToOne(() => Material, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'material_id' })
  material: Material;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  /** Group lesson in whose context the page was opened (null for admin preview). */
  @Column({ type: 'uuid', nullable: true })
  groupLessonId: string | null;

  @ManyToOne(() => Lesson, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'group_lesson_id' })
  groupLesson: Lesson | null;

  @Column({ type: 'int', nullable: true })
  page: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;
}
