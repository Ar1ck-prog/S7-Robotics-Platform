import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';
import { api, ApiError } from './api';
import type { MethodologyState, Skill } from './domain';
import { tr } from '@/lib/i18n';

export type AttendanceStatus = 'present' | 'absent' | 'excused' | 'late';

export const ATTENDANCE: Record<AttendanceStatus, { label: string; short: string; tone: 'success' | 'danger' | 'info' | 'warning' }> = {
  present: { label: tr('Пришёл'), short: tr('Был'), tone: 'success' },
  absent: { label: tr('Не пришёл'), short: tr('Нет'), tone: 'danger' },
  excused: { label: tr('Уважительная'), short: tr('Уваж.'), tone: 'info' },
  late: { label: tr('Опоздал'), short: tr('Опозд.'), tone: 'warning' },
};

export interface DayLesson {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'planned' | 'done' | 'cancelled';
  programNumber: number | null;
  room: string | null;
  feedbackSentAt: string | null;
  groupId: string;
  groupName: string;
  courseName: string;
  courseColor: string;
  branchName: string | null;
  mentorName: string | null;
  topic: string | null;
  studentsCount: number;
  markedCount: number;
  presentCount: number;
  substitution: boolean;
  methodologyAt: string;
  programId: string | null;
}

export interface FeedbackMediaItem {
  key: string;
  kind: 'image' | 'video';
  name: string;
  size: number;
  url: string;
}

export interface WorkspaceStudent {
  id: string;
  fullName: string;
  birthDate: string | null;
  notes: string | null;
  inRoster: boolean;
  attendance: { status: AttendanceStatus; comment: string | null; markedAt: string } | null;
  feedback: { text: string; skillIds: string[]; rating: number | null } | null;
}

export interface Workspace {
  lesson: {
    id: string;
    startsAt: string;
    endsAt: string;
    status: 'planned' | 'done' | 'cancelled';
    programNumber: number | null;
    room: string | null;
    cancelReason: string | null;
    feedbackSentAt: string | null;
    substitution: boolean;
    mentorName: string | null;
  };
  group: { id: string; name: string; courseName: string; courseColor: string; branchName: string | null };
  attendance: { canEdit: boolean; editableUntil: string | null; reason: string | null };
  students: WorkspaceStudent[];
  feedback: { text: string; skillIds: string[]; media: FeedbackMediaItem[]; sentAt: string | null; updatedAt: string | null; templates: string[] };
  skills: Skill[];
  lessonSkillIds: string[];
  methodology: MethodologyState;
  nav: { prev: string | null; next: string | null };
}

export const useDay = (date?: string) =>
  useQuery({
    queryKey: ['classwork-day', date ?? 'today'],
    queryFn: () => api<{ date: string; lessons: DayLesson[] }>(`/classwork/day${date ? `?date=${date}` : ''}`),
    refetchInterval: 60_000,
  });

/** Mentor's «lesson of the week»: programs that open a new lesson every Saturday morning. */
export const useWeek = () =>
  useQuery({
    queryKey: ['classwork-week'],
    queryFn: () => api<{ lessons: DayLesson[] }>('/classwork/week'),
    refetchInterval: 300_000,
  });

export const useWorkspace = (lessonId?: string) =>
  useQuery({
    queryKey: ['workspace', lessonId],
    queryFn: () => api<Workspace>(`/lessons/${lessonId}/workspace`),
    enabled: !!lessonId,
  });

// ---------------- offline attendance queue ----------------

interface QueuedMark {
  lessonId: string;
  studentId: string;
  status: AttendanceStatus;
  comment?: string | null;
  clientTs: string;
}

const KEY = 's7.attendance-queue.v1';
const listeners = new Set<() => void>();
const read = (): QueuedMark[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as QueuedMark[];
  } catch {
    return [];
  }
};
const write = (q: QueuedMark[]) => {
  localStorage.setItem(KEY, JSON.stringify(q));
  listeners.forEach((l) => l());
};

let flushing: Promise<void> | null = null;

/** Sends queued marks lesson by lesson. Network errors keep the queue; server refusals drop the marks and report. */
export function flushAttendance(onSettled?: (lessonId: string) => void): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    const queue = read();
    const lessons = [...new Set(queue.map((m) => m.lessonId))];
    for (const lessonId of lessons) {
      // the latest mark per child wins
      const latest = new Map<string, QueuedMark>();
      for (const m of queue.filter((x) => x.lessonId === lessonId)) latest.set(m.studentId, m);
      const items = [...latest.values()];
      try {
        await api(`/lessons/${lessonId}/attendance`, {
          method: 'PUT',
          body: { items: items.map(({ studentId, status, comment, clientTs }) => ({ studentId, status, comment, clientTs })) },
        });
        write(read().filter((m) => !(m.lessonId === lessonId && items.some((i) => i.studentId === m.studentId && i.clientTs >= m.clientTs))));
        onSettled?.(lessonId);
      } catch (e) {
        if (e instanceof ApiError && e.status !== 0 && e.status !== 401 && e.status < 500) {
          write(read().filter((m) => m.lessonId !== lessonId));
          toast.error(tr('Отметки не сохранены: {0}', e.message));
          onSettled?.(lessonId);
        }
        // offline / server down: keep for the next attempt
      }
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

export function queueMarks(marks: Omit<QueuedMark, 'clientTs'>[]) {
  const ts = new Date().toISOString();
  write([...read(), ...marks.map((m) => ({ ...m, clientTs: ts }))]);
}

/** Pending marks of a lesson + online state; flushes on reconnect and every 15 s. */
export function useAttendanceSync(lessonId?: string) {
  const qc = useQueryClient();
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  const [online, setOnline] = React.useState(() => navigator.onLine);

  React.useEffect(() => {
    listeners.add(force);
    const settle = (id: string) => {
      void qc.invalidateQueries({ queryKey: ['workspace', id] });
      void qc.invalidateQueries({ queryKey: ['classwork-day'] });
    };
    const flush = () => void flushAttendance(settle);
    const on = () => {
      setOnline(true);
      flush();
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const t = setInterval(flush, 15_000);
    flush();
    return () => {
      listeners.delete(force);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      clearInterval(t);
    };
  }, [qc]);

  const pending = read().filter((m) => !lessonId || m.lessonId === lessonId);
  const pendingByStudent = new Map(pending.map((m) => [m.studentId, m]));
  return { online, pending: pendingByStudent, pendingCount: pendingByStudent.size };
}
