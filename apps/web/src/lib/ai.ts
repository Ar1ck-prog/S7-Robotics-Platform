import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useUser } from './auth';
import { tr } from '@/lib/i18n';

export interface AiStatus {
  /** the assistant can be used right now */
  enabled: boolean;
  /** the server has an API key (otherwise the admin switch does nothing) */
  configured: boolean;
}

/** AI features show up only for staff and only when the server has a key and admins have not switched it off. */
export function useAi(): AiStatus {
  const user = useUser();
  const staff = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN' || user.role === 'MENTOR';
  const q = useQuery({ queryKey: ['ai-status'], queryFn: () => api<AiStatus>('/ai/status'), enabled: staff, staleTime: 5 * 60_000, retry: false });
  return q.data ?? { enabled: false, configured: false };
}

export type LeadGoal = 'auto' | 'first_contact' | 'trial_invite' | 'trial_reminder' | 'after_trial' | 'follow_up';

export const LEAD_GOALS: { value: LeadGoal; label: string }[] = [
  { value: 'auto', label: tr('По этапу заявки') },
  { value: 'first_contact', label: tr('Первый ответ') },
  { value: 'trial_invite', label: tr('Пригласить на пробное') },
  { value: 'trial_reminder', label: tr('Напомнить о пробном') },
  { value: 'after_trial', label: tr('После пробного') },
  { value: 'follow_up', label: tr('Вернуть к разговору') },
];

export interface Briefing {
  headline: string;
  items: { tone: 'danger' | 'warning' | 'info' | 'success'; title: string; text: string; link: string | null }[];
  generatedAt: string;
}
