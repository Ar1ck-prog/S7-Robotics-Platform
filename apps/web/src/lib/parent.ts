import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { api } from './api';
import type { AttendanceStatus, FeedbackMediaItem } from './classwork';
import type { ScheduleSlot } from './domain';

export interface ChildGroup {
  id: string;
  name: string;
  room: string | null;
  schedule: ScheduleSlot[];
  courseName: string;
  courseColor: string;
  branchName: string | null;
  branchAddress: string | null;
  mentorId: string | null;
  mentorName: string | null;
}

export interface Child {
  id: string;
  fullName: string;
  birthDate: string | null;
  status: string;
  school: string | null;
  groups: ChildGroup[];
  attendancePct: number | null;
  lessonsAttended: number;
  nextLesson: { id: string; startsAt: string; endsAt: string; groupName: string; room: string | null } | null;
  unreadFeedback: number;
}

export interface FeedLesson {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'planned' | 'done' | 'cancelled';
  cancelReason: string | null;
  programNumber: number | null;
  groupName: string;
  courseName: string;
  courseColor: string;
  mentorName: string | null;
  topic: string | null;
  goals: string | null;
  parentSummary: string | null;
  homework: string | null;
  attendance: AttendanceStatus | null;
  attendanceComment: string | null;
  feedback: {
    sentAt: string;
    text: string;
    note: { text: string; rating: number | null } | null;
    skills: { id: string; name: string }[];
    media: FeedbackMediaItem[];
  } | null;
}

export type ProgramLessonState = 'done' | 'missed' | 'planned' | 'unmarked' | 'later';

export interface Progress {
  skills: { id: string; name: string; direction: string | null; times: number; firstAt: string; lastAt: string }[];
  programs: {
    groupId: string;
    groupName: string;
    courseColor: string;
    programId: string | null;
    programName: string | null;
    totalSkills: number;
    lessons: { number: number; topic: string; state: ProgramLessonState; date: string | null }[];
  }[];
  months: { month: string; present: number; late: number; absent: number; excused: number }[];
  summary: { attendancePct: number | null; lessonsAttended: number; skills: number; notes: number };
}

export const useChildren = () => useQuery({ queryKey: ['parent', 'children'], queryFn: () => api<Child[]>('/parent/children'), staleTime: 30_000 });

const LAST_CHILD = 's7.parent.child';

/** Selected child: ?child= in the URL (links from notifications), otherwise the last one viewed, otherwise the first. */
export function useActiveChild() {
  const children = useChildren();
  const [params, setParams] = useSearchParams();
  const list = children.data ?? [];
  const wanted = params.get('child') ?? localStorage.getItem(LAST_CHILD);
  const child = list.find((c) => c.id === wanted) ?? list[0] ?? null;
  React.useEffect(() => {
    if (child) localStorage.setItem(LAST_CHILD, child.id);
  }, [child]);
  const select = React.useCallback(
    (id: string) => {
      localStorage.setItem(LAST_CHILD, id);
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.set('child', id);
          next.delete('lesson');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return { query: children, children: list, child, select };
}

export const useFeed = (childId: string | undefined) =>
  useInfiniteQuery({
    queryKey: ['parent', 'feed', childId],
    enabled: !!childId,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<{ items: FeedLesson[]; nextCursor: string | null }>(`/parent/children/${childId}/feed`, { query: { before: pageParam ?? undefined, limit: 10 } }),
    getNextPageParam: (last) => last.nextCursor,
  });

export const useFeedLesson = (childId: string | undefined, lessonId: string | null) =>
  useQuery({
    queryKey: ['parent', 'lesson', childId, lessonId],
    enabled: !!childId && !!lessonId,
    queryFn: () => api<FeedLesson>(`/parent/children/${childId}/lessons/${lessonId}`),
    retry: false,
  });

export const useProgress = (childId: string | undefined) =>
  useQuery({ queryKey: ['parent', 'progress', childId], enabled: !!childId, queryFn: () => api<Progress>(`/parent/children/${childId}/progress`) });
