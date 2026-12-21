import type { User, UserStatus } from './types';
import { tr } from '@/lib/i18n';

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
  trialAt?: string|null;
  trialMentorId?: string|null;
  trialLessonId?: string|null;
  phone?: string | null;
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
  /** active contracts: day of month and price in tiyn; only the admin student list sends it */
  payments?: { day: number; amount: number; type: 'monthly' | 'per_lesson' | 'package' }[];
  createdAt: string;
  branchId: string | null;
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
  trial: { label: tr('Пробный'), tone: 'brand' },
  active: { label: tr('Учится'), tone: 'success' },
  paused: { label: tr('Пауза'), tone: 'warning' },
  left: { label: tr('Ушёл'), tone: 'neutral' },
};

export const GROUP_STATUS: Record<GroupStatus, { label: string; tone: 'brand' | 'success' | 'warning' | 'neutral' }> = {
  recruiting: { label: tr('Набор'), tone: 'brand' },
  active: { label: tr('Идёт'), tone: 'success' },
  paused: { label: tr('Пауза'), tone: 'warning' },
  archived: { label: tr('Архив'), tone: 'neutral' },
};

export const RELATION: Record<Relation, string> = { mother: tr('Мама'), father: tr('Папа'), guardian: tr('Опекун'), other: tr('Родственник') };

export const LESSON_STATUS: Record<LessonStatus, { label: string; tone: 'brand' | 'success' | 'danger' }> = {
  planned: { label: tr('Запланировано'), tone: 'brand' },
  done: { label: tr('Проведено'), tone: 'success' },
  cancelled: { label: tr('Отменено'), tone: 'danger' },
};

export function scheduleLabel(slots: ScheduleSlot[]) {
  const days = ['', tr('Пн'), tr('Вт'), tr('Ср'), tr('Чт'), tr('Пт'), tr('Сб'), tr('Вс')];
  return [...slots]
    .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime))
    .map((s) => `${days[s.weekday]} ${s.startTime}`)
    .join(' · ');
}

export type { User };

/* ---------------- Methodology ---------------- */

export interface Skill {
  id: string;
  name: string;
  direction: string | null;
}

export interface PlanStage {
  title: string;
  minutes: number;
  description?: string;
}

export type MaterialKind = 'document' | 'image' | 'video';
export type MaterialStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface Material {
  id: string;
  lessonId: string;
  title: string;
  kind: MaterialKind;
  status: MaterialStatus;
  pages: number;
  version: number;
  rootId: string | null;
  originalName: string;
  mimeType?: string;
  size: number;
  error?: string | null;
  sortOrder?: number;
  createdAt?: string;
}

export interface Bilingual {
  kk: string;
  ru: string;
}

/** Class quiz question; `correct` is the index in `options`. */
export interface QuizQuestion {
  question: Bilingual;
  options: Bilingual[];
  correct: number;
  fact?: Bilingual;
}

export interface MethodologyLesson {
  id: string;
  programId: string;
  number: number;
  topic: string;
  goals: string | null;
  skillIds: string[];
  plan: PlanStage[];
  equipment: string | null;
  parentSummary: string | null;
  homework: string | null;
  isHidden?: boolean;
  quiz?: QuizQuestion[];
  materials: Material[];
}

export interface MethodologyLessonFull extends MethodologyLesson {
  program: { id: string; name: string };
  skills: Skill[];
  history: Material[];
  prev: { id: string; number: number; topic: string } | null;
  next: { id: string; number: number; topic: string } | null;
}

export interface ProgramSummary {
  id: string;
  name: string;
  description: string | null;
  courseId: string | null;
  course: Course | null;
  isActive: boolean;
  weeklyRelease: boolean;
  lessonsCount: number;
  lessonsWithMaterials: number;
  materialsCount: number;
  materialsReady: number;
  materialsFailed: number;
  groups: { id: string; name: string }[];
}

export interface ProgramDetails extends Omit<ProgramSummary, 'groups'> {
  lessons: MethodologyLesson[];
  groups: { id: string; name: string; programStartNumber: number; lastDone: number | null; nextNumber: number | null }[];
}

export type MethodologyState =
  | { state: 'open'; releaseAt: string; lesson: MethodologyLesson & { skills: Skill[]; program: { id: string; name: string } } }
  | { state: 'locked'; releaseAt: string; programNumber: number | null }
  | { state: 'no_program' | 'no_number' | 'missing' | 'cancelled' | 'hidden'; programNumber: number | null };

export interface MediaSession {
  materialId: string;
  kind: MaterialKind;
  status: MaterialStatus;
  pages: number;
  urls: string[];
  hls?: string;
  ttl: number;
  expiresAt?: number;
}

export const MATERIAL_STATUS: Record<MaterialStatus, { label: string; tone: 'brand' | 'success' | 'warning' | 'danger' | 'neutral' }> = {
  pending: { label: tr('В очереди'), tone: 'neutral' },
  processing: { label: tr('Обработка'), tone: 'brand' },
  ready: { label: tr('Готово'), tone: 'success' },
  failed: { label: tr('Ошибка'), tone: 'danger' },
};

/** Same rule as the server: the first standalone 1–3 digit number in the file name is the lesson number. */
export function lessonNumberFromName(name: string): number | null {
  const base = name.replace(/\.[^.]+$/, '');
  const m = base.match(/(?:^|[^\d])(\d{1,3})(?!\d)/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 400 ? n : null;
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return tr('{0} Б', bytes);
  if (bytes < 1024 ** 2) return tr('{0} КБ', (bytes / 1024).toFixed(0));
  if (bytes < 1024 ** 3) return tr('{0} МБ', (bytes / 1024 ** 2).toFixed(1));
  return tr('{0} ГБ', (bytes / 1024 ** 3).toFixed(2));
}
