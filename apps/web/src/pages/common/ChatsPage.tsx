import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { isSameDay } from 'date-fns';
import { ArrowLeft, Check, CheckCheck, FileText, Headset, Loader2, MessageSquarePlus, MessagesSquare, Paperclip, SendHorizontal, X } from 'lucide-react';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/data';
import { SearchInput } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Avatar, Card, Skeleton } from '@/components/ui/surface';
import { api, ApiError, uploadWithProgress } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { type ChatMessage, type MessagesPage, type Thread, threadTitle, useChatRealtime, useContacts, useMessages, useThreads } from '@/lib/chat';
import { relativeDay, shortDate, time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/**
 * Chats for all roles (spec 5.7). Desktop: list + conversation side by side; phone: one at a time.
 * ?thread=<id> opens a conversation; ?mentor=&child= (parent's child card) or ?parent=&child= (mentor's student card) opens or creates one.
 */
export default function ChatsPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const threadId = params.get('thread');
  const threads = useThreads();
  const [newOpen, setNewOpen] = React.useState(false);
  const qc = useQueryClient();

  const openThread = React.useCallback(
    (id: string | null) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          if (id) n.set('thread', id);
          else n.delete('thread');
          n.delete('mentor');
          n.delete('parent');
          n.delete('child');
          return n;
        },
        { replace: !id },
      ),
    [setParams],
  );

  // deep links: parent's child card (?mentor=&child=) or mentor's student card (?parent=&child=) — find or create the thread
  const mentor = params.get('mentor');
  const parent = params.get('parent');
  const child = params.get('child');
  React.useEffect(() => {
    const body =
      user.role === 'PARENT' && mentor && child
        ? { kind: 'mentor', mentorId: mentor, studentId: child }
        : user.role === 'MENTOR' && parent && child
          ? { kind: 'mentor', parentId: parent, studentId: child }
          : null;
    if (!body) return;
    api<{ id: string }>('/chats/open', { method: 'POST', body })
      .then((r) => {
        void qc.invalidateQueries({ queryKey: ['chats'], exact: true });
        openThread(r.id);
      })
      .catch((e) => toast.error(e instanceof ApiError ? e.message : tr('Не удалось открыть чат')));
  }, [mentor, parent, child, user.role, openThread, qc]);

  const current = threads.data?.find((t) => t.id === threadId) ?? null;

  return (
    <div className="-mb-24 flex h-[calc(100dvh-10.25rem)] gap-4 sm:h-[calc(100dvh-11rem)] lg:-mb-8 lg:h-[calc(100dvh-8.5rem)]">
      <Card className={cn('flex w-full min-w-0 flex-col overflow-hidden md:w-[340px] md:shrink-0', threadId && 'hidden md:flex')}>
        <ThreadList threads={threads} activeId={threadId} onOpen={openThread} onNew={() => setNewOpen(true)} />
      </Card>
      <Card className={cn('min-w-0 flex-1 flex-col overflow-hidden', threadId ? 'flex' : 'hidden md:flex')}>
        {threadId ? (
          <Conversation key={threadId} threadId={threadId} thread={current} onBack={() => openThread(null)} />
        ) : (
          <div className="grid flex-1 place-items-center">
            <EmptyState icon={<MessagesSquare />} title={tr('Выберите чат')} description={tr('Слева — все ваши переписки. Новые сообщения приходят сразу.')} />
          </div>
        )}
      </Card>
      <NewChatDialog open={newOpen} onOpenChange={setNewOpen} onOpened={openThread} />
    </div>
  );
}

function ThreadList({
  threads,
  activeId,
  onOpen,
  onNew,
}: {
  threads: ReturnType<typeof useThreads>;
  activeId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const user = useUser();
  const [q, setQ] = React.useState('');
  const list = (threads.data ?? []).filter((t) => {
    if (!q.trim()) return true;
    const { title, subtitle } = threadTitle(t, user.role);
    return `${title} ${subtitle} ${t.studentName ?? ''}`.toLowerCase().includes(q.trim().toLowerCase());
  });
  return (
    <>
      <div className="flex items-center gap-2 border-b border-line p-3">
        <h1 className="flex-1 pl-1 text-lg font-extrabold tracking-tight">{tr('Чаты')}</h1>
        <Button size="sm" variant="soft" onClick={onNew}>
          <MessageSquarePlus /> {tr('Новый')}
        </Button>
      </div>
      {(threads.data?.length ?? 0) > 6 && (
        <div className="border-b border-line p-3">
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Поиск по имени')} aria-label={tr('Поиск чата')} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {threads.isLoading ? (
          <div className="grid gap-1 p-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-16 rounded-xl" />
            ))}
          </div>
        ) : threads.isError ? (
          <ErrorState error={threads.error} onRetry={() => threads.refetch()} />
        ) : !list.length ? (
          <EmptyState
            compact
            icon={<MessagesSquare />}
            title={q ? tr('Ничего не нашлось') : tr('Переписок пока нет')}
            description={
              q ? undefined : user.role === 'PARENT' ? tr('Напишите ментору или администрации — кнопка «Новый».') : tr('Начните разговор кнопкой «Новый».')
            }
          />
        ) : (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5 p-2">
            {list.map((t) => (
              <li key={t.id}>
                <ThreadRow t={t} active={t.id === activeId} onClick={() => onOpen(t.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function ThreadRow({ t, active, onClick }: { t: Thread; active: boolean; onClick: () => void }) {
  const user = useUser();
  const { title, subtitle } = threadTitle(t, user.role);
  const mine = t.lastAuthorId === user.id;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-colors', active ? 'bg-primary-soft' : 'hover:bg-surface-2')}
    >
      {t.kind === 'admin' && user.role === 'PARENT' ? (
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-950 text-white">
          <Headset className="size-5" />
        </span>
      ) : (
        <Avatar name={title} size={44} className="ring-0" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className={cn('truncate text-[15px]', t.unread ? 'font-extrabold' : 'font-semibold')}>{title}</span>
          {t.lastMessageAt && <span className="shrink-0 text-[11px] text-fg-subtle">{listTime(t.lastMessageAt)}</span>}
        </div>
        <div className="truncate text-xs text-fg-subtle">{subtitle}</div>
        <div className="mt-0.5 flex items-center gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-[13px]', t.unread ? 'font-semibold text-fg' : 'text-fg-muted')}>
            {t.lastMessagePreview ? `${mine ? tr('Вы: ') : ''}${t.lastMessagePreview}` : tr('Нет сообщений')}
          </span>
          {t.unread > 0 && (
            <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-fg">
              {t.unread}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

const listTime = (d: string) => (isSameDay(new Date(d), new Date()) ? time(d) : shortDate(d));

function Conversation({ threadId, thread, onBack }: { threadId: string; thread: Thread | null; onBack: () => void }) {
  const user = useUser();
  const qc = useQueryClient();
  const messages = useMessages(threadId);
  const scroller = React.useRef<HTMLDivElement>(null);
  const atBottom = React.useRef(true);

  const pages = messages.data?.pages ?? [];
  const items = React.useMemo(() => [...pages].reverse().flatMap((p) => p.items), [pages]);
  const othersReadAt = pages[0]?.othersReadAt ? new Date(pages[0].othersReadAt).getTime() : 0;

  const markRead = React.useCallback(() => {
    void api(`/chats/${threadId}/read`, { method: 'POST' })
      .then(() => {
        qc.setQueryData<Thread[]>(['chats'], (d) => d?.map((t) => (t.id === threadId ? { ...t, unread: 0 } : t)));
        void qc.invalidateQueries({ queryKey: ['counters'] });
      })
      .catch(() => undefined);
  }, [threadId, qc]);

  React.useEffect(() => {
    if (messages.isSuccess) markRead();
  }, [messages.isSuccess, markRead]);

  useChatRealtime(user.id, threadId, (m) => {
    if (m.authorId !== user.id) markRead();
  });

  // keep the view pinned to the newest message unless the user scrolled up to read history
  const lastId = items.at(-1)?.id;
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lastId, messages.isSuccess]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 60 && messages.hasNextPage && !messages.isFetchingNextPage) {
      const prev = el.scrollHeight;
      void messages.fetchNextPage().then(() => requestAnimationFrame(() => (el.scrollTop = el.scrollHeight - prev)));
    }
  };

  const title = thread ? threadTitle(thread, user.role) : { title: tr('Чат'), subtitle: '' };
  const watching = user.role === 'ADMIN' && thread?.kind === 'mentor' && !thread.isParticipant;

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-3 py-2.5 sm:px-4">
        <Button size="icon-sm" variant="ghost" className="md:hidden" onClick={onBack} aria-label={tr('Назад к списку')}>
          <ArrowLeft />
        </Button>
        {thread?.kind === 'admin' && user.role === 'PARENT' ? (
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-950 text-white">
            <Headset className="size-5" />
          </span>
        ) : (
          <Avatar name={title.title} size={40} className="ring-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">{title.title}</div>
          <div className="truncate text-xs text-fg-subtle">{title.subtitle}</div>
        </div>
        {user.role !== 'PARENT' && thread?.parentPhone && (
          <Button asChild size="sm" variant="secondary" className="hidden sm:inline-flex">
            <a href={`tel:${thread.parentPhone}`}>{tr('Позвонить')}</a>
          </Button>
        )}
      </div>

      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto bg-bg/40 px-3 py-4 sm:px-5" aria-live="polite">
        {messages.isLoading ? (
          <div className="grid gap-3">
            <Skeleton className="h-12 w-2/3 rounded-2xl" />
            <Skeleton className="ml-auto h-12 w-1/2 rounded-2xl" />
            <Skeleton className="h-16 w-3/5 rounded-2xl" />
          </div>
        ) : messages.isError ? (
          <ErrorState error={messages.error} onRetry={() => messages.refetch()} />
        ) : !items.length ? (
          <div className="grid h-full place-items-center text-center text-sm text-fg-subtle">
            <div>
              <MessagesSquare className="mx-auto mb-2 size-8 text-brand-500" />
              {tr('Напишите первое сообщение')}
            </div>
          </div>
        ) : (
          <>
            {messages.isFetchingNextPage && <Loader2 className="mx-auto mb-3 size-5 animate-spin text-fg-subtle" />}
            {items.map((m, i) => {
              const prev = items[i - 1];
              const newDay = !prev || !isSameDay(new Date(prev.createdAt), new Date(m.createdAt));
              const grouped = !newDay && prev.authorId === m.authorId && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
              return (
                <React.Fragment key={m.id}>
                  {newDay && (
                    <div className="my-3 flex justify-center">
                      <span className="rounded-full bg-surface-2 px-3 py-1 text-[11px] font-semibold text-fg-muted">{relativeDay(m.createdAt)}</span>
                    </div>
                  )}
                  <Bubble
                    m={m}
                    mine={m.authorId === user.id}
                    grouped={grouped}
                    read={othersReadAt >= new Date(m.createdAt).getTime()}
                    showAuthor={thread?.kind === 'admin' || user.role === 'ADMIN'}
                  />
                </React.Fragment>
              );
            })}
          </>
        )}
      </div>

      {watching && (
        <div className="border-t border-line bg-info-soft px-4 py-2 text-xs text-info">
          {tr('Вы видите переписку как администратор. Если напишете, участники увидят ваше сообщение.')}
        </div>
      )}
      <Composer
        threadId={threadId}
        onSent={() => {
          atBottom.current = true;
        }}
      />
    </>
  );
}

function Bubble({ m, mine, grouped, read, showAuthor }: { m: ChatMessage; mine: boolean; grouped: boolean; read: boolean; showAuthor: boolean }) {
  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start', grouped ? 'mt-0.5' : 'mt-3')}>
      <div className={cn('max-w-[82%] sm:max-w-[70%]', m.pending && 'opacity-60')}>
        {!mine && showAuthor && !grouped && (
          <div className="mb-0.5 px-3 text-[11px] font-semibold text-fg-subtle">
            {m.authorName}
            {m.authorRole === 'ADMIN' ? tr(' · администрация') : m.authorRole === 'MENTOR' ? tr(' · ментор') : ''}
          </div>
        )}
        <div
          className={cn(
            'rounded-2xl px-3.5 py-2 shadow-xs',
            mine ? 'rounded-br-md bg-primary text-primary-fg' : 'rounded-bl-md border border-line bg-surface text-fg',
          )}
        >
          {m.attachments.map((a) =>
            a.kind === 'image' ? (
              <a key={a.key} href={a.url} target="_blank" rel="noreferrer" className="-mx-1.5 mb-1.5 mt-0.5 block overflow-hidden rounded-xl">
                <img src={a.url} alt={a.name} loading="lazy" className="max-h-72 w-full object-cover" />
              </a>
            ) : (
              <a
                key={a.key}
                href={a.url}
                target="_blank"
                rel="noreferrer"
                className={cn('mb-1.5 mt-0.5 flex items-center gap-2 rounded-xl p-2 text-sm font-semibold', mine ? 'bg-white/15' : 'bg-surface-2')}
              >
                <FileText className="size-5 shrink-0" />
                <span className="min-w-0 truncate">{a.name}</span>
              </a>
            ),
          )}
          {m.text && <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">{m.text}</p>}
          <div className={cn('mt-0.5 flex items-center justify-end gap-1 text-[10px]', mine ? 'text-primary-fg/75' : 'text-fg-subtle')}>
            {time(m.createdAt)}
            {mine &&
              (m.pending ? (
                <Loader2 className="size-3 animate-spin" />
              ) : read ? (
                <CheckCheck className="size-3.5" aria-label={tr('Прочитано')} />
              ) : (
                <Check className="size-3.5" aria-label={tr('Доставлено')} />
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Composer({ threadId, onSent }: { threadId: string; onSent: () => void }) {
  const user = useUser();
  const qc = useQueryClient();
  const [text, setText] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const area = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    el.style.overflowY = el.scrollHeight > 160 ? 'auto' : 'hidden';
  }, [text]);

  const append = (m: ChatMessage, replaceId?: string) =>
    qc.setQueryData<InfiniteData<MessagesPage>>(['chat', threadId], (d) => {
      if (!d) return d;
      const [first, ...rest] = d.pages;
      const items = first.items.filter((x) => x.id !== replaceId && x.id !== m.id);
      return { ...d, pages: [{ ...first, items: [...items, m] }, ...rest] };
    });

  const send = async () => {
    const body = text.trim();
    if (!body && !file) return;
    const tempId = `tmp-${Date.now()}`;
    append({
      id: tempId,
      threadId,
      authorId: user.id,
      authorName: user.fullName,
      authorRole: user.role,
      text: body,
      createdAt: new Date().toISOString(),
      attachments: [],
      pending: true,
    });
    setText('');
    const f = file;
    setFile(null);
    onSent();
    try {
      let saved: ChatMessage;
      if (f) {
        const form = new FormData();
        form.append('file', f);
        if (body) form.append('text', body);
        saved = await uploadWithProgress<ChatMessage>(`/chats/${threadId}/messages`, form, setProgress);
      } else {
        saved = await api<ChatMessage>(`/chats/${threadId}/messages`, { method: 'POST', body: { text: body } });
      }
      append(saved, tempId);
      void qc.invalidateQueries({ queryKey: ['chats'], exact: true });
    } catch (e) {
      qc.setQueryData<InfiniteData<MessagesPage>>(['chat', threadId], (d) =>
        d ? { ...d, pages: d.pages.map((p, i) => (i === 0 ? { ...p, items: p.items.filter((x) => x.id !== tempId) } : p)) } : d,
      );
      setText(body);
      toast.error(e instanceof ApiError ? e.message : tr('Сообщение не отправлено'));
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="border-t border-line bg-surface p-2.5 sm:p-3">
      {file && (
        <div className="mb-2 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
          <Paperclip className="size-4 text-fg-subtle" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          {progress !== null ? (
            <span className="tabular text-xs text-fg-subtle">{progress}%</span>
          ) : (
            <button
              type="button"
              onClick={() => setFile(null)}
              aria-label={tr('Убрать файл')}
              className="grid size-7 place-items-center rounded-full hover:bg-surface"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}
      <div className="flex items-end gap-2">
        <input
          ref={input}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            e.target.value = '';
          }}
        />
        <Button size="icon" variant="ghost" onClick={() => input.current?.click()} aria-label={tr('Прикрепить фото или PDF')}>
          <Paperclip className="size-5" />
        </Button>
        <textarea
          ref={area}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={tr('Сообщение…')}
          aria-label={tr('Текст сообщения')}
          maxLength={4000}
          className="max-h-40 min-h-10 flex-1 resize-none rounded-xl border border-line bg-bg px-3.5 py-2.5 text-[15px] leading-snug placeholder:text-fg-subtle focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15"
        />
        <Button size="icon" onClick={() => void send()} disabled={!text.trim() && !file} aria-label={tr('Отправить')}>
          <SendHorizontal className="size-5" />
        </Button>
      </div>
    </div>
  );
}

function NewChatDialog({ open, onOpenChange, onOpened }: { open: boolean; onOpenChange: (v: boolean) => void; onOpened: (id: string) => void }) {
  const user = useUser();
  const contacts = useContacts(open);
  const qc = useQueryClient();
  const [q, setQ] = React.useState('');
  const [busy, setBusy] = React.useState<string | null>(null);

  const start = async (key: string, body: Record<string, string>) => {
    setBusy(key);
    try {
      const r = await api<{ id: string }>('/chats/open', { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['chats'], exact: true });
      onOpenChange(false);
      onOpened(r.id);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Не удалось открыть чат'));
    } finally {
      setBusy(null);
    }
  };

  const term = q.trim().toLowerCase();
  const parents = (contacts.data?.parents ?? []).filter((p) => !term || `${p.parentName} ${p.studentName}`.toLowerCase().includes(term));
  const row = (key: string, name: string, sub: string, onClick: () => void, icon?: React.ReactNode) => (
    <li key={key}>
      <button
        type="button"
        disabled={!!busy}
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left hover:bg-surface-2 disabled:opacity-60"
      >
        {icon ?? <Avatar name={name} size={40} className="ring-0" />}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{name}</div>
          <div className="truncate text-[13px] text-fg-subtle">{sub}</div>
        </div>
        {busy === key && <Loader2 className="size-4 animate-spin text-fg-subtle" />}
      </button>
    </li>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Новый чат')}
        description={user.role === 'PARENT' ? tr('Ментор вашего ребёнка или администрация центра') : tr('Выберите родителя')}
      >
        {contacts.isLoading ? (
          <div className="grid gap-2">
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-14 rounded-xl" />
          </div>
        ) : contacts.isError ? (
          <ErrorState error={contacts.error} onRetry={() => contacts.refetch()} />
        ) : (
          <>
            {user.role !== 'PARENT' && (contacts.data?.parents.length ?? 0) > 6 && (
              <SearchInput
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={tr('Родитель или ребёнок')}
                aria-label={tr('Поиск')}
                className="mb-2"
              />
            )}
            <ul className="-mx-2 grid grid-cols-[minmax(0,1fr)] gap-0.5">
              {contacts.data?.admin &&
                row(
                  'admin',
                  tr('Администрация S7'),
                  tr('Оплата, расписание, переводы'),
                  () => void start('admin', { kind: 'admin' }),
                  <span className="grid size-10 place-items-center rounded-full bg-brand-950 text-white">
                    <Headset className="size-5" />
                  </span>,
                )}
              {contacts.data?.mentors.map((m) =>
                row(
                  `${m.mentorId}:${m.studentId}`,
                  m.mentorName,
                  tr('ментор · {0} · {1}', m.studentName.split(' ')[0], m.groupName),
                  () => void start(`${m.mentorId}:${m.studentId}`, { kind: 'mentor', mentorId: m.mentorId, studentId: m.studentId }),
                ),
              )}
              {parents.map((p) =>
                row(
                  `${p.parentId}:${p.studentId ?? ''}`,
                  p.parentName,
                  user.role === 'ADMIN' ? tr('дети: {0}', p.studentName) : tr('родитель · {0}', p.studentName),
                  () =>
                    void start(
                      `${p.parentId}:${p.studentId ?? ''}`,
                      user.role === 'ADMIN' ? { kind: 'admin', parentId: p.parentId } : { kind: 'mentor', parentId: p.parentId, studentId: p.studentId! },
                    ),
                ),
              )}
            </ul>
            {!contacts.data?.admin && !contacts.data?.mentors.length && !parents.length && (
              <p className="py-6 text-center text-sm text-fg-subtle">{q ? tr('Никого не нашлось') : tr('Пока не с кем начать чат')}</p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
