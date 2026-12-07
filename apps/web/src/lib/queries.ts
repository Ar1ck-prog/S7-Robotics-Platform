import { useQuery } from '@tanstack/react-query';
import { api, type Page } from './api';
import type { Branch, Course, Group, LessonView, ProgramSummary } from './domain';
import type { User } from './types';

export const useCourses = () => useQuery({ queryKey: ['courses'], queryFn: () => api<Course[]>('/courses'), staleTime: 300_000 });
export const useBranches = () => useQuery({ queryKey: ['branches'], queryFn: () => api<Branch[]>('/branches'), staleTime: 300_000 });

export const useGroups = (params: Record<string, string | undefined> = {}) =>
  useQuery({ queryKey: ['groups', params], queryFn: () => api<Page<Group>>('/groups', { query: { pageSize: 200, ...params } }) });

export const useMentors = () =>
  useQuery({
    queryKey: ['users', { role: 'MENTOR' }],
    queryFn: () => api<Page<User>>('/users', { query: { role: 'MENTOR', pageSize: 200 } }),
    staleTime: 60_000,
  });

export const useLessons = (params: { from: string; to: string; groupId?: string; mentorId?: string; studentId?: string; branchId?: string }, enabled = true) =>
  useQuery({ queryKey: ['lessons', params], queryFn: () => api<LessonView[]>('/lessons', { query: params }), enabled });

export const usePrograms = () => useQuery({ queryKey: ['programs'], queryFn: () => api<ProgramSummary[]>('/programs'), staleTime: 60_000 });
