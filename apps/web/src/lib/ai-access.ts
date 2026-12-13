import { api, ApiError } from '@/lib/api';
import { tr } from '@/lib/i18n';

/** Shapes of /api/ai-admin/data-access/* and /api/ai/data-chat (see apps/api/src/ai-access). */

export type AiProfile = 'internal_admin' | 'mentor' | 'parent' | 'whatsapp';
export type AccessLevel = 'no_access' | 'aggregated' | 'read_limited' | 'read_full';
export const PROFILES: AiProfile[] = ['internal_admin', 'mentor', 'parent', 'whatsapp'];
export const LEVELS: AccessLevel[] = ['no_access', 'aggregated', 'read_limited', 'read_full'];
export const LEVEL_RANK: Record<AccessLevel, number> = { no_access: 0, aggregated: 1, read_limited: 2, read_full: 3 };

export const LEVEL_LABEL: Record<AccessLevel, string> = {
  no_access: tr('Нет доступа'),
  aggregated: tr('Только статистика'),
  read_limited: tr('Ограниченное чтение'),
  read_full: tr('Полное чтение'),
};
export const LEVEL_HINT: Record<AccessLevel, string> = {
  no_access: tr('ИИ не видит эти данные'),
  aggregated: tr('Только числа без имён; малые группы скрываются'),
  read_limited: tr('Записи с урезанным набором полей'),
  read_full: tr('Записи со всеми допустимыми полями'),
};

export const PROFILE_HINT: Record<AiProfile, string> = {
  internal_admin: tr('Администраторы в разделе «ИИ-помощник».'),
  mentor: tr('Преподаватели: только их группы и ученики из них.'),
  parent: tr('Родители: только их собственные дети.'),
  whatsapp: tr('Внешние клиенты в WhatsApp: только публичная информация и обезличенная статистика.'),
};

export const AI_KEY = 'ai-access';

export type Levels = Record<string, AccessLevel>;

export interface ProfileSettings {
  enabled: boolean;
  dataAccessEnabled: boolean;
  provider: 'deepseek' | 'anthropic';
  model: string | null;
  systemPrompt: string | null;
  language: 'auto' | 'ru' | 'kk' | 'en';
  style: 'friendly' | 'formal' | 'brief';
  maxAnswerTokens: number;
  maxRecords: number;
  maxToolCalls: number;
  dailyRequestLimit: number;
  dailyBudgetUsd: number;
  allowedTools: string[] | null;
  updatedAt?: string;
}

export interface ProfileView {
  profile: AiProfile;
  settings: ProfileSettings;
  configured: Levels;
  effective: Levels;
  ceiling: Levels;
  tools: string[];
}

export interface ToolInfo {
  name: string;
  category: string;
  minLevel: AccessLevel;
  description: string;
}

export interface DataAccessOverview {
  global: { aiEnabled: boolean; dataAccessEnabled: boolean };
  profiles: ProfileView[];
  tools: ToolInfo[];
  readerRole: boolean;
  labels: { categories: Record<string, string>; profiles: Record<string, string> };
  levels: AccessLevel[];
}

export interface ToolCall {
  tool: string;
  category: string | null;
  level: AccessLevel | null;
  allowed: boolean;
  reason: string | null;
  records: number;
  durationMs: number;
}

export interface DataChatResult {
  text: string;
  toolsUsed: string[];
  calls: ToolCall[];
  blocked: ToolCall[];
  categories: string[];
  usage: { inputTokens: number | null; outputTokens: number | null; costUsd: number | null };
  durationMs: number;
  provider: string;
  model: string;
  profile: AiProfile;
  requestId: string;
}

export interface AccessLogRow {
  id: string;
  createdAt: string;
  profile: AiProfile;
  source: 'chat' | 'test' | 'whatsapp';
  tool: string;
  category: string | null;
  level: AccessLevel | null;
  records: number;
  allowed: boolean;
  reason: string | null;
  durationMs: number;
  args: unknown;
  requestId: string | null;
  userId: string | null;
  userName: string | null;
  userRole: string | null;
}

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

export const SOURCE_LABEL: Record<string, string> = { chat: tr('Чат'), test: tr('Тест'), whatsapp: 'WhatsApp' };

export const fetchDataAccess = () => api<DataAccessOverview>('/ai-admin/data-access');
export const sendDataChat = (messages: Turn[]) => api<DataChatResult>('/ai/data-chat', { method: 'POST', body: { messages: messages.slice(-20) } });

/** Readable text for a failed AI request (503 = AI switched off, 429 = limit reached). */
export function aiErrText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 503) return `${tr('ИИ сейчас отключён.')} ${e.message}`.trim();
    if (e.status === 429) return `${tr('Лимит вопросов исчерпан.')} ${e.message} ${tr('Попробуйте позже.')}`.trim();
    return e.message;
  }
  return tr('ИИ сейчас недоступен. Попробуйте ещё раз.');
}

export const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} ${tr('с')}` : `${ms} ${tr('мс')}`);
