import type { User, UserStatus } from './types';

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface Course {
  id: string;
  name: string;
  direction: string;
  level: string | null;
  description: string | null;
  ageFrom: number | null;
  ageTo: number | null;
  color: string;
  defaultProgramId: string | null;
  isActive: boolean;
}

export interface ScheduleSlot {
  weekday: number;
  startTime: string;
  durationMin: number;
}

export type GroupStatus = 'recruiting' | 'active' | 'paused' | 'archived';

export interface MiniUser {
  id: string;
  fullName: string;
  phone?: string;
  email?: string | null;
  status?: UserStatus;
}

export interface Group {
  id: string;
  name: string;
  courseId: string;
  course: Course;
  branchId: string;
  branch: Branch;
  mentorId: string | null;
  mentor: MiniUser | null;
  programId: string | null;
  programStartNumber: number;
  schedule: ScheduleSlot[];
  room: string | null;
  capacity: number;
  status: GroupStatus;
  startDate: string | null;
  endDate: string | null;
  studentsCount?: number;
  nextLessonAt?: string | null;
}

export type StudentStatus = 'trial' | 'active' | 'paused' | 'left';
export type Relation = 'mother' | 'father' | 'guardian' | 'other';

export interface ParentLink {
  id: string;
  relation: Relation;
  isPrimary: boolean;
  parentId: string;
  parent: MiniUser;
}

export interface Enrollment {
  id: string;
  startDate: string;
  endDate: string | null;
  group: {
    id: string;
    name: string;
    mentorId: string | null;
    schedule: ScheduleSlot[];
    course: Pick<Course, 'id' | 'name' | 'color' | 'direction'>;
    mentor?: MiniUser | null;
  };
}

export interface Student {
  id: string;
  fullName: string;
  birthDate: string | null;
  photoKey: string | null;
  school: string | null;
  notes: string | null;
  status: StudentStatus;
  parents: ParentLink[];
  enrollments: Enrollment[];
  history?: { id: string; startDate: string; endDate: string | null; endReason: string | null; groupId: string; groupName: string }[];
  createdAt: string;
}

export interface GroupDetails extends Group {
  students: (Student & { enrollmentId: string; startDate: string })[];
  stats: { done: number; planned: number; cancelled: number; lastProgramNumber: number | null };
}

export type LessonStatus = 'planned' | 'done' | 'cancelled';

export interface LessonView {
  id: string;
  groupId: string;
  groupName: string;
  courseName: string;
  courseColor: string;
  branchName: string | null;
  startsAt: string;
  endsAt: string;
  date: string;
  startTime: string;
  status: LessonStatus;
  mentorId: string | null;
  mentorName: string | null;
  isSubstitution: boolean;
  programNumber: number | null;
  programId: string | null;
  originalStartsAt: string | null;
  cancelReason: string | null;
  cancelledByCenter: boolean;
  room: string | null;
  feedbackSentAt: string | null;
  studentsCount?: number;
}

export interface InviteLink {
  url: string;
  expiresAt: string;
}

export const STUDENT_STATUS: Record<StudentStatus, { label: string; tone: 'brand' | 'success' | 'warning' | 'neutral' }> = {
  trial: { label: 'Пробный', tone: 'brand' },
  active: { label: 'Учится', tone: 'success' },
  paused: { label: 'Пауза', tone: 'warning' },
  left: { label: 'Ушёл', tone: 'neutral' },
};

export const GROUP_STATUS: Record<GroupStatus, { label: string; tone: 'brand' | 'success' | 'warning' | 'neutral' }> = {
  recruiting: { label: 'Набор', tone: 'brand' },
  active: { label: 'Идёт', tone: 'success' },
  paused: { label: 'Пауза', tone: 'warning' },
  archived: { label: 'Архив', tone: 'neutral' },
};

export const RELATION: Record<Relation, string> = { mother: 'Мама', father: 'Папа', guardian: 'Опекун', other: 'Родственник' };

export const LESSON_STATUS: Record<LessonStatus, { label: string; tone: 'brand' | 'success' | 'danger' }> = {
  planned: { label: 'Запланировано', tone: 'brand' },
  done: { label: 'Проведено', tone: 'success' },
  cancelled: { label: 'Отменено', tone: 'danger' },
};

export function scheduleLabel(slots: ScheduleSlot[]) {
  const days = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  return [...slots]
    .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime))
    .map((s) => `${days[s.weekday]} ${s.startTime}`)
    .join(' · ');
}

export type { User };
