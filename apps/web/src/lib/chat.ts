import { type InfiniteData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { useRealtimeEvent } from './realtime';
import type { Role } from './types';
import { tr } from '@/lib/i18n';

export interface Thread {
  id: string;
  kind: 'mentor' | 'admin';
  parentId: string;
  mentorId: string | null;
  studentId: string | null;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  lastAuthorId: string | null;
  parentName: string;
  parentPhone: string;
  mentorName: string | null;
  studentName: string | null;
  isParticipant: boolean;
  unread: number;
}

export interface ChatAttachment {
  key: string;
  kind: 'image' | 'file';
  name: string;
  size: number;
  contentType: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  authorRole: Role | null;
  text: string;
  createdAt: string;
  attachments: ChatAttachment[];
  /** client-only: being sent */
  pending?: boolean;
}

export interface MessagesPage {
  items: ChatMessage[];
  hasMore: boolean;
  othersReadAt: string | null;
}

export interface Contacts {
  mentors: { mentorId: string; mentorName: string; studentId: string; studentName: string; groupName: string }[];
  parents: { parentId: string; parentName: string; studentId: string | null; studentName: string }[];
  admin: boolean;
}

export const useThreads = () => useQuery({ queryKey: ['chats'], queryFn: () => api<Thread[]>('/chats') });
export const useContacts = (enabled: boolean) =>
  useQuery({ queryKey: ['chats', 'contacts'], queryFn: () => api<Contacts>('/chats/contacts'), enabled, staleTime: 60_000 });

export const useMessages = (threadId: string | null) =>
  useInfiniteQuery({
    queryKey: ['chat', threadId],
    enabled: !!threadId,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<MessagesPage>(`/chats/${threadId}/messages`, { query: { before: pageParam ?? undefined } }),
    // pages go from newest to oldest; the cursor is the first (oldest) message of the last loaded page
    getNextPageParam: (last) => (last.hasMore ? (last.items[0]?.createdAt ?? null) : null),
  });

/** Title and subtitle of a thread from the viewer's point of view. */
export function threadTitle(t: Thread, role: Role) {
  const child = t.studentName?.split(' ')[0];
  if (t.kind === 'admin')
    return role === 'PARENT'
      ? { title: tr('Администрация S7'), subtitle: tr('Ответим в рабочее время') }
      : { title: t.parentName, subtitle: tr('родитель · администрация') };
  if (role === 'PARENT') return { title: t.mentorName ?? tr('Ментор'), subtitle: tr('ментор · {0}', child ?? '') };
  if (role === 'MENTOR') return { title: t.parentName, subtitle: tr('родитель · {0}', t.studentName ?? '') };
  return { title: `${t.parentName} ↔ ${t.mentorName ?? tr('ментор')}`, subtitle: tr('про {0}', t.studentName ?? tr('ребёнка')) };
}

/** Keeps the thread list and open conversations in sync with Socket.IO events. */
export function useChatRealtime(meId: string, openThreadId: string | null, onIncoming: (m: ChatMessage) => void) {
  const qc = useQueryClient();
  useRealtimeEvent('chat.message', (p) => {
    const m = p as ChatMessage;
    qc.setQueryData<InfiniteData<MessagesPage>>(['chat', m.threadId], (d) => {
      if (!d) return d;
      const exists = d.pages.some((pg) => pg.items.some((x) => x.id === m.id));
      if (exists) return d;
      const [first, ...rest] = d.pages;
      return { ...d, pages: [{ ...first, items: [...first.items.filter((x) => !(x.pending && x.text === m.text)), m] }, ...rest] };
    });
    void qc.invalidateQueries({ queryKey: ['chats'], exact: true });
    if (m.threadId === openThreadId) onIncoming(m);
  });
  useRealtimeEvent('chat.read', (p) => {
    const e = p as { threadId: string; userId: string; at: string };
    if (e.userId === meId) return;
    qc.setQueryData<InfiniteData<MessagesPage>>(['chat', e.threadId], (d) =>
      d ? { ...d, pages: d.pages.map((pg, i) => (i === 0 ? { ...pg, othersReadAt: e.at } : pg)) } : d,
    );
  });
}
