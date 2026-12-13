import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Archive, ArchiveRestore, ArrowLeft, CheckCircle2, Hand, Info, MoreVertical, Trash2, UserPlus } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Composer } from '@/components/ai-admin/Composer';
import { CreateLeadDialog, EraseDialog } from '@/components/ai-admin/ConversationDialogs';
import { DraftCard } from '@/components/ai-admin/DraftCard';
import { MessageBubble } from '@/components/ai-admin/MessageBubble';
import { Note } from '@/components/ai-admin/parts';
import { TemplateDialog } from '@/components/ai-admin/TemplateDialog';
import { Button } from '@/components/ui/button';
import { ErrorState, Segmented } from '@/components/ui/data';
import { ConfirmDialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { Avatar, Badge, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { type AiSettings, type ConversationDetail, displayName, errText, fetchSettings, KEY, latestLeadSuggestion, MODE_HINT, MODE_LABEL, type Mode } from '@/lib/ai-admin';
import { phone as fmtPhone, relativeDay, time } from '@/lib/format';
import { parseISO } from 'date-fns';
import { tr } from '@/lib/i18n';

const MODES: Mode[] = ['auto', 'approval', 'manual'];

export function ConversationThread({ id, onBack, onGone }: { id: string; onBack: () => void; onGone: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [KEY, 'conversation', id], queryFn: () => api<ConversationDetail>(`/ai-admin/conversations/${id}`), refetchInterval: 4000 });
  const settings = useQuery({ queryKey: [KEY, 'settings'], queryFn: fetchSettings, staleTime: 30_000 });
  const c = q.data;
  const refresh = React.useCallback(() => void qc.invalidateQueries({ queryKey: [KEY] }), [qc]);

  const [confirmAuto, setConfirmAuto] = React.useState(false);
  const [templateOpen, setTemplateOpen] = React.useState(false);
  const [leadOpen, setLeadOpen] = React.useState(false);
  const [eraseOpen, setEraseOpen] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // mark as read when opened and whenever new customer messages arrive while it is open
  const unread = c?.unreadCount ?? 0;
  const markRead = useMutation({ mutationFn: () => api(`/ai-admin/conversations/${id}/read`, { method: 'POST' }), onSuccess: refresh });
  const markedFor = React.useRef('');
  React.useEffect(() => {
    const key = `${id}:${unread}:${c?.messages.length}`;
    if (unread > 0 && markedFor.current !== key) {
      markedFor.current = key;
      markRead.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, unread, c?.messages.length]);

  const setMode = useMutation({
    mutationFn: (mode: Mode) => api<ConversationDetail>(`/ai-admin/conversations/${id}/mode`, { method: 'PUT', body: { mode } }),
    onSuccess: (r, mode) => {
      toast.success(
        mode === 'manual' ? tr('Режим «{0}». Отменено черновиков ИИ: {1}', MODE_LABEL.manual, r.cancelled ?? 0) : tr('Режим «{0}»', MODE_LABEL[mode]),
      );
      setConfirmAuto(false);
      refresh();
    },
    onError: (e) => toast.error(errText(e)),
  });
  const patch = useMutation({
    mutationFn: (body: { archived?: boolean; needsHuman?: boolean }) => api(`/ai-admin/conversations/${id}`, { method: 'PATCH', body }),
    onSuccess: (_r, body) => {
      toast.success(
        body.needsHuman === false
          ? tr('Отмечено как решённое')
          : body.archived
            ? tr('Переписка в архиве')
            : body.archived === false
              ? tr('Переписка возвращена из архива')
              : tr('Сохранено'),
      );
      refresh();
    },
    onError: (e) => toast.error(errText(e)),
  });
  const send = useMutation({
    mutationFn: (body: string) => api(`/ai-admin/conversations/${id}/messages`, { method: 'POST', body: { body } }),
    onSuccess: refresh,
    onError: (e) => toast.error(errText(e)),
  });
  const decide = useMutation({
    mutationFn: (v: { messageId: string; action: 'approve' | 'reject' | 'retry'; body?: string }) =>
      api(`/ai-admin/messages/${v.messageId}/${v.action}`, {
        method: 'POST',
        body: v.action === 'approve' && v.body !== undefined ? { body: v.body } : undefined,
      }),
    onMutate: (v) => setBusyId(v.messageId),
    onSettled: () => setBusyId(null),
    onSuccess: (_r, v) => {
      toast.success(
        v.action === 'approve'
          ? tr('Ответ поставлен в очередь на отправку')
          : v.action === 'reject'
            ? tr('Черновик отклонён')
            : tr('Повторная отправка запущена'),
      );
      refresh();
    },
    onError: (e) => {
      toast.error(errText(e));
      refresh();
    },
  });

  // keep the view at the bottom unless the person scrolled up to read history
  const scroller = React.useRef<HTMLDivElement>(null);
  const stick = React.useRef(true);
  const count = c?.messages.length ?? 0;
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [count, id, c?.messages.at(-1)?.status]);

  if (q.isLoading)
    return (
      <div className="grid flex-1 content-start gap-4 p-4" aria-busy>
        <Skeleton className="h-12 rounded-xl" />
        <Skeleton className="h-16 w-2/3 rounded-2xl" />
        <Skeleton className="ml-auto h-16 w-2/3 rounded-2xl" />
      </div>
    );
  if (q.isError || !c) {
    const gone = (q.error as { status?: number } | null)?.status === 404;
    return (
      <div className="flex-1 p-4">
        <Button variant="ghost" size="sm" className="mb-3 lg:hidden" onClick={onBack}>
          <ArrowLeft />
          {tr('К списку')}
        </Button>
        <ErrorState error={q.error} onRetry={gone ? onGone : () => void q.refetch()} />
      </div>
    );
  }

  const s: AiSettings | undefined = settings.data;
  const autoIdle = c.mode === 'auto' && s && !(s.aiEnabled && s.autoSendEnabled);
  const name = displayName(c);
  const suggestion = latestLeadSuggestion(c.messages);
  const items: React.ReactNode[] = [];
  let lastDay = '';
  for (const m of c.messages) {
    const day = relativeDay(parseISO(m.createdAt));
    if (day !== lastDay) {
      lastDay = day;
      items.push(
        <div key={`d-${m.id}`} className="my-1 text-center text-[11px] font-semibold text-fg-subtle">
          {day}
        </div>,
      );
    }
    if (m.status === 'draft' && m.author === 'ai')
      items.push(
        <DraftCard
          key={m.id}
          m={m}
          windowOpen={c.windowOpen}
          busy={busyId === m.id}
          onApprove={(mid, body) => decide.mutate({ messageId: mid, action: 'approve', body })}
          onReject={(mid) => decide.mutate({ messageId: mid, action: 'reject' })}
        />,
      );
    else items.push(<MessageBubble key={m.id} m={m} retrying={busyId === m.id} onRetry={(mid) => decide.mutate({ messageId: mid, action: 'retry' })} />);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface px-3 py-2.5">
        <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={onBack} aria-label={tr('К списку переписок')}>
          <ArrowLeft />
        </Button>
        <Avatar name={name} size={36} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-bold leading-tight">{name}</h2>
          <p className="truncate text-xs text-fg-subtle">
            {fmtPhone(c.phone)}
            {c.language ? ` · ${c.language.toUpperCase()}` : ''}
            {c.lead && (
              <>
                {' · '}
                <Link to="/admin/leads" className="text-brand-600 hover:underline dark:text-brand-300">
                  {tr('Заявка:')} {c.lead.name}
                </Link>
              </>
            )}
          </p>
        </div>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={tr('Действия с перепиской')}>
              <MoreVertical />
            </Button>
          </MenuTrigger>
          <MenuContent>
            {!c.lead && (
              <MenuItem onSelect={() => setLeadOpen(true)}>
                <UserPlus className="size-4" />
                {tr('Создать заявку')}
              </MenuItem>
            )}
            <MenuItem onSelect={() => patch.mutate({ archived: !c.archived })}>
              {c.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
              {c.archived ? tr('Вернуть из архива') : tr('В архив')}
            </MenuItem>
            <MenuSeparator />
            <MenuItem danger onSelect={() => setEraseOpen(true)}>
              <Trash2 className="size-4" />
              {tr('Удалить переписку…')}
            </MenuItem>
          </MenuContent>
        </Menu>
        <div className="flex w-full flex-wrap items-center gap-2">
          <Segmented<Mode>
            size="sm"
            value={c.mode}
            onChange={(m) => {
              if (m === c.mode || setMode.isPending) return;
              if (m === 'auto') setConfirmAuto(true);
              else setMode.mutate(m);
            }}
            options={MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          />
          {c.archived && <Badge tone="outline">{tr('В архиве')}</Badge>}
          <Badge tone={c.windowOpen ? 'success' : 'outline'}>
            {c.windowOpen && c.windowExpiresAt ? tr('Окно до {0}', time(c.windowExpiresAt)) : tr('Окно 24 ч закрыто')}
          </Badge>
        </div>
      </header>

      <div className="grid gap-2 px-3 pt-2 empty:hidden">
        {c.needsHuman && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm">
            <Hand className="size-4 shrink-0 text-danger" aria-hidden />
            <p className="min-w-0 flex-1">
              <b>{tr('Нужен человек.')}</b> {c.handoffReason ?? tr('ИИ передал диалог администратору.')}
            </p>
            <Button size="sm" variant="secondary" loading={patch.isPending} onClick={() => patch.mutate({ needsHuman: false })}>
              <CheckCircle2 />
              {tr('Решено')}
            </Button>
          </div>
        )}
        {autoIdle && (
          <Note tone="warning" className="flex items-start gap-2">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {tr('Режим «Авто» сейчас работает как «С одобрением»:')} {s && !s.aiEnabled ? tr('ИИ выключен') : tr('глобальная автоотправка выключена')}
              {tr('. Включить можно в')}{' '}
              <Link to="/admin/ai-admin/behavior" className="font-semibold underline">
                {tr('«Поведение ИИ»')}
              </Link>
              .
            </span>
          </Note>
        )}
        {suggestion && !c.lead && (
          <div role="region" aria-label={tr('ИИ предлагает создать заявку')} className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-500/30 bg-primary-soft px-3.5 py-2.5 text-sm">
            <Sparkles className="size-4 shrink-0 text-brand-500" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{tr('ИИ предлагает создать заявку')}</p>
              <p className="break-words text-fg-muted">
                {[suggestion.parentName, suggestion.childName && `${tr('ребёнок')} ${suggestion.childName}`, suggestion.childAge && `${suggestion.childAge} ${tr('лет')}`, suggestion.interest]
                  .filter(Boolean)
                  .join(' · ') || tr('Клиент хочет записаться')}
              </p>
            </div>
            <Button size="sm" onClick={() => setLeadOpen(true)}>
              <UserPlus />
              {tr('Создать заявку')}
            </Button>
          </div>
        )}
        {c.mode === 'manual' && <p className="text-xs text-fg-subtle">{tr('Режим «Вручную»: ИИ не пишет в этой переписке.')}</p>}
      </div>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3"
        role="log"
        aria-label={tr('Сообщения')}
        aria-live="polite"
      >
        {c.messages.length ? items : <p className="py-10 text-center text-sm text-fg-subtle">{tr('Сообщений пока нет.')}</p>}
      </div>

      <Composer
        windowOpen={c.windowOpen}
        windowExpiresAt={c.windowExpiresAt}
        sending={send.isPending}
        onSend={(t) => send.mutateAsync(t)}
        onTemplate={() => setTemplateOpen(true)}
      />

      <ConfirmDialog
        open={confirmAuto}
        onOpenChange={setConfirmAuto}
        title={tr('Включить режим «Авто»?')}
        description={
          <>
            {MODE_HINT.auto} {tr('Ответы ИИ будут уходить клиенту «')}
            {name}
            {tr('» без вашей проверки.')}
            {s && !(s.aiEnabled && s.autoSendEnabled) && tr(' Сейчас глобальная автоотправка выключена, поэтому ничего не уйдёт без одобрения.')}
          </>
        }
        confirmText={tr('Включить «Авто»')}
        loading={setMode.isPending}
        onConfirm={() => setMode.mutate('auto')}
      />
      <TemplateDialog conversationId={id} open={templateOpen} onOpenChange={setTemplateOpen} onSent={refresh} />
      <CreateLeadDialog conversationId={id} defaultName={c.profileName ?? ''} suggestion={suggestion} open={leadOpen} onOpenChange={setLeadOpen} onDone={refresh} />
      <EraseDialog
        conversationId={id}
        label={name}
        open={eraseOpen}
        onOpenChange={setEraseOpen}
        onDone={() => {
          refresh();
          onGone();
        }}
      />
    </div>
  );
}
