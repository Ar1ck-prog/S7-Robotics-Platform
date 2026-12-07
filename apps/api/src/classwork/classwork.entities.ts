import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Lesson, Student } from '../center/center.entities';
import { AppBaseEntity } from '../common/entities/base.entity';

export enum AttendanceStatus {
  PRESENT = 'present',
  ABSENT = 'absent',
  EXCUSED = 'excused',
  LATE = 'late',
}

@Entity('attendance')
@Index(['lessonId', 'studentId'], { unique: true })
export class Attendance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lesson_id' })
  lesson: Lesson;

  @Index()
  @Column({ type: 'uuid' })
  studentId: string;

  @ManyToOne(() => Student)
  @JoinColumn({ name: 'student_id' })
  student: Student;

  @Column({ type: 'enum', enum: AttendanceStatus, enumName: 'attendance_status' })
  status: AttendanceStatus;

  @Column({ type: 'varchar', length: 255, nullable: true })
  comment: string | null;

  @Column({ type: 'uuid', nullable: true })
  markedById: string | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  markedAt: Date;
}

export interface FeedbackMedia {
  key: string;
  kind: 'image' | 'video';
  name: string;
  size: number;
}

/** studentId = null → common feedback for the whole group; otherwise a personal note about the child. */
@Entity('lesson_feedback')
@Index(['lessonId', 'studentId'], { unique: true, where: 'deleted_at IS NULL' })
export class LessonFeedback extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lesson_id' })
  lesson: Lesson;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  studentId: string | null;

  @Column({ type: 'text', default: '' })
  text: string;

  /** Skill ids mastered on this lesson. */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  skillIds: string[];

  @Column({ type: 'int', nullable: true })
  rating: number | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  media: FeedbackMedia[];

  @Column({ type: 'uuid', nullable: true })
  authorId: string | null;
}
