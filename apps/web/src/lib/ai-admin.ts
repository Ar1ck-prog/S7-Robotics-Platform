import { api, ApiError } from '@/lib/api';
import { tr } from '@/lib/i18n';

/** Shapes of /api/ai-admin/* (see apps/api/src/ai-admin and whatsapp/conversations.service.ts). */

export type Mode = 'auto' | 'approval' | 'manual';
export type MessageStatus = 'received' | 'draft' | 'queued' | 'sending' | 'accepted' | 'sent' | 'delivered' | 'read' | 'failed' | 'cancelled';
export type Author = 'customer' | 'ai' | 'admin' | 'system';
export type InboxFilter = 'all' | 'unread' | 'needs_human' | 'drafts' | 'archived';
export type KnowledgeKind = 'direction' | 'methodology' | 'age' | 'price' | 'schedule' | 'address' | 'contact' | 'faq' | 'other';

export const KEY = 'ai-admin';

export const MODE_LABEL: Record<Mode, string> = { auto: tr('Авто'), approval: tr('С одобрением'), manual: tr('Вручную') };
export const MODE_HINT: Record<Mode, string> = {
  auto: tr('ИИ отвечает сам — но только если включена глобальная автоотправка («Поведение ИИ»). Иначе работает как «С одобрением».'),
  approval: tr('ИИ пишет черновики, каждый ответ уходит клиенту только после вашего одобрения.'),
  manual: tr('ИИ молчит, пишут только люди. Неотправленные черновики ИИ будут отменены.'),
};

export const KIND_LABEL: Record<KnowledgeKind, string> = {
  direction: tr('Направления'),
  methodology: tr('Методика'),
  age: tr('Возраст'),
  price: tr('Цены'),
  schedule: tr('Расписание'),
  address: tr('Адрес'),
  contact: tr('Контакты'),
  faq: tr('Частые вопросы'),
  other: tr('Другое'),
};
export const KINDS = Object.keys(KIND_LABEL) as KnowledgeKind[];
export const LANG_LABEL: Record<string, string> = { ru: tr('Русский'), kk: tr('Қазақша'), en: 'English', any: tr('Любой язык') };

export const errText = (e: unknown, fallback = tr('Не получилось. Попробуйте ещё раз.')) => (e instanceof ApiError ? e.message : fallback);

export interface ConversationRow {
  id: string;
  phone: string;
  profileName: string | null;
  mode: Mode;
  needsHuman: boolean;
  handoffReason: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  lastInboundAt: string | null;
  archived: boolean;
  language: string | null;
  leadId: string | null;
  leadName: string | null;
  leadStatus: string | null;
  drafts: number;
  recentFailures: number;
  windowOpen: boolean;
  windowExpiresAt: string | null;
}

export interface WaMessage {
  id: string;
  direction: 'in' | 'out';
  author: Author;
  type: string;
  body: string | null;
  media: Record<string, unknown> | null;
  template: { name: string; language: string; params: string[] } | null;
  status: MessageStatus;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  approvedAt: string | null;
  aiMeta: Record<string, unknown> | null;
}

/** What the AI picked up about an enrolment wish (aiMeta.leadSuggestion); the administrator creates the lead. */
export interface LeadSuggestion {
  parentName: string | null;
  childName: string | null;
  childAge: number | null;
  interest: string | null;
}

/** The latest suggestion in a conversation (newest message wins). */
export function latestLeadSuggestion(messages: WaMessage[]): LeadSuggestion | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const v = messages[i].aiMeta?.leadSuggestion as Partial<LeadSuggestion> | undefined;
    if (v && typeof v === 'object')
      return {
        parentName: v.parentName ?? null,
        childName: v.childName ?? null,
        childAge: typeof v.childAge === 'number' ? v.childAge : null,
        interest: v.interest ?? null,
      };
  }
  return null;
}

export interface ConversationDetail extends Omit<ConversationRow, 'leadName' | 'leadStatus' | 'drafts' | 'recentFailures'> {
  lead: { id: string; name: string; childName: string | null; childAge: number | null; status: string; source: string } | null;
  messages: WaMessage[];
  /** only after PUT mode */
  cancelled?: number;
}

export interface Overview {
  conversations: number;
  unread: number;
  needsHuman: number;
  drafts: number;
  failedToday: number;
  openWindows: number;
  pendingEvents: number;
  leadsWeek: number;
  spentTodayUsd: number;
  dailyBudgetUsd: number;
  aiEnabled: boolean;
  autoSendEnabled: boolean;
  defaultMode: Mode;
  whatsapp: { configured: boolean; enabled: boolean; lastError: string | null; lastCheckedAt: string | null };
  deepseek: { enabled: boolean; hasKey: boolean; lastError: string | null; lastCheckedAt: string | null };
  queue: { waiting?: number; active?: number; delayed?: number; failed?: number } | null;
}

export interface AiSettings {
  aiEnabled: boolean;
  autoSendEnabled: boolean;
  defaultMode: Mode;
  model: string;
  persona: string | null;
  publishCatalog: boolean;
  createLeads: boolean;
  dailyBudgetUsd: number;
  maxRepliesPerHour: number;
  retentionDays: number;
  updatedAt: string;
}

export interface KnowledgeItem {
  id: string;
  kind: KnowledgeKind;
  title: string;
  content: string;
  lang: string;
  published: boolean;
  sort: number;
}

export interface PublicFact {
  ref: string;
  kind: string;
  title: string;
  content: string;
}

export interface Template {
  name: string;
  language: string;
  status: string;
  category: string;
  bodyParams: number;
  bodyText: string | null;
}

export const fetchSettings = () => api<AiSettings>('/ai-admin/settings');
export const saveSettings = (patch: Partial<AiSettings>) => api<AiSettings>('/ai-admin/settings', { method: 'PUT', body: patch });

export const displayName = (c: { profileName: string | null; phone: string }) => c.profileName?.trim() || c.phone;
