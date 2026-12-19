import { Events } from './Events';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isToday } from 'date-fns';
import { AlarmClock, ArrowRight, CheckCircle2, ClipboardList, Flag, LayoutGrid, MessageSquare, Plus, RotateCcw, Trash2, Users } from 'lucide-react';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Segmented } from '@/components/ui/data';
import { Field, Input, NativeSelect, SearchInput, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { Avatar, Badge, Card, Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { dateTime, relativeDay, time } from '@/lib/format';
import { useGroups } from '@/lib/queries';
import { useRealtimeEvent } from '@/lib/realtime';
import type { User } from '@/lib/types';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

type Status = 'new' | 'in_progress' | 'done';
type Priority = 'low' | 'normal' | 'high';

interface Task {
  eventTitle?: string;
  eventDate?: string;
  id: string;
  title: string;
  description: string | null;
  status: Status;
  priority: Priority;
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
  assigneeId: string;
  assigneeName: string;
  createdById: string;
  createdByName: string;
  groupId: string | null;
  groupName: string | null;
  studentId: string | null;
  studentName: string | null;
  overdue: boolean;
  comments: number;
}

interface TaskDetails extends Omit<Task, 'comments'> {
  comments: { id: string; text: string; createdAt: string; authorId: string; authorName: string; authorRole: string }[];
}

const COLUMNS: { status: Status; label: string; dot: string }[] = [
  { status: 'new', label: tr('Новые'), dot: 'bg-info' },
  { status: 'in_progress', label: tr('В работе'), dot: 'bg-warning' },
  { status: 'done', label: tr('Готово'), dot: 'bg-success' },
];
const PRIORITY: Record<Priority, { label: string; tone: 'neutral' | 'brand' | 'danger' }> = {
  low: { label: tr('Низкий'), tone: 'neutral' },
  normal: { label: tr('Обычный'), tone: 'brand' },
  high: { label: tr('Срочно'), tone: 'danger' },
};
const NEXT: Record<Status, { to: Status; label: string } | null> = {
  new: { to: 'in_progress', label: tr('Взять в работу') },
  in_progress: { to: 'done', label: tr('Готово') },
  done: null,
};

const useTasks = (params: { assigneeId?: string; q?: string }) =>
  useQuery({ queryKey: ['tasks', params], queryFn: () => api<Task[]>('/tasks', { query: params }) });

/** Task board (spec 5.4): admins assign and track, mentors move their own tasks to "Done". */
export default function TasksPage() {
  const user = useUser();
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  const [params, setParams] = useSearchParams();
  const events = params.get('view') === 'events';
  const openId = params.get('task');
  const [assignee, setAssignee] = React.useState('');
  const [q, setQ] = React.useState('');
  const [mobileCol, setMobileCol] = React.useState<Status>('new');
  const [createOpen, setCreateOpen] = React.useState(false);
  const tasks = useTasks({ assigneeId: assignee || undefined, q: q.trim() || undefined });
  const qc = useQueryClient();
  useRealtimeEvent('tasks.changed', () => void qc.invalidateQueries({ queryKey: ['tasks'] }));
  const people = useAssignees(isAdmin);

  const open = (id: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id) n.set('task', id);
        else n.delete('task');
        return n;
      },
      { replace: true },
    );

  const move = async (t: Task, status: Status) => {
    qc.setQueriesData<Task[]>({ queryKey: ['tasks'] }, (d) => d?.map((x) => (x.id === t.id ? { ...x, status } : x)));
    try {
      await api(`/tasks/${t.id}`, { method: 'PATCH', body: { status } });
      if (status === 'done') toast.success(tr('Задача выполнена'), { description: isAdmin ? undefined : tr('Администратор получит уведомление') });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Не удалось изменить статус'));
    }
    void qc.invalidateQueries({ queryKey: ['tasks'] }); void qc.invalidateQueries({queryKey:['task-events']});
    void qc.invalidateQueries({ queryKey: ['counters'] });
  };

  const items = tasks.data ?? [];
  const overdue = items.filter((t) => t.overdue).length;

  return (
    <>
      <PageHeader
        title={events ? 'События' : isAdmin ? 'Задачи команды' : tr('Мои задачи')}
        description={
          events ? (isAdmin ? 'Планируйте события и следите за подготовкой команды' : 'Ваши задачи по событиям') : tasks.data
            ? tr('{0} в работе{1}', items.filter((t) => t.status !== 'done').length, overdue ? tr(' · просрочено {0}', overdue) : '')
            : tr('Новые, в работе и выполненные')
        }
        actions={
          !events && isAdmin && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus /> {tr('Новая задача')}
            </Button>
          )
        }
      />

      <div className="mb-5 flex border-b border-line">
        {['Задачи','События'].map((label,i)=><button key={label} onClick={()=>setParams(i?{view:'events'}:{})}
          className={'border-b-2 px-5 py-3 text-sm font-bold '+(events===!!i?'border-primary text-primary':'border-transparent text-fg-muted')}>{label}</button>)}
      </div>
      {events ? <Events admin={isAdmin} people={people} open={open}/> : <>
      {(isAdmin || items.length > 8) && (
        <div className="mb-4 flex flex-wrap gap-2">
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Поиск по задачам')} aria-label={tr('Поиск')} className="max-w-xs" />
          {isAdmin && (
            <NativeSelect value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label={tr('Исполнитель')} className="w-auto min-w-48">
              <option value="">{tr('Все исполнители')}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </NativeSelect>
          )}
        </div>
      )}

      <Segmented
        className="mb-3 w-full lg:hidden [&>button]:flex-1"
        value={mobileCol}
        onChange={setMobileCol}
        options={COLUMNS.map((c) => ({ value: c.status, label: `${c.label} · ${items.filter((t) => t.status === c.status).length}` }))}
      />

      {tasks.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {COLUMNS.map((c) => (
            <Skeleton key={c.status} className="h-72 rounded-2xl" />
          ))}
        </div>
      ) : tasks.isError ? (
        <ErrorState error={tasks.error} onRetry={() => tasks.refetch()} />
      ) : !items.length && !q && !assignee ? (
        <Card>
          <EmptyState
            icon={<ClipboardList />}
            title={isAdmin ? tr('Задач пока нет') : tr('Задач нет — можно выдохнуть')}
            description={
              isAdmin
                ? tr('Поставьте задачу ментору: срок, приоритет и привязка к группе или ребёнку.')
                : tr('Когда администратор поставит задачу, она появится здесь и придёт уведомление.')
            }
            action={
              isAdmin && (
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus /> {tr('Новая задача')}
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {COLUMNS.map((col) => {
            const list = items.filter((t) => t.status === col.status);
            return (
              <section
                key={col.status}
                className={cn('min-w-0 rounded-2xl bg-surface-2/60 p-2.5', mobileCol !== col.status && 'hidden lg:block')}
                aria-label={col.label}
              >
                <h2 className="mb-2 flex items-center gap-2 px-1.5 pt-1 text-sm font-bold">
                  <span className={cn('size-2 rounded-full', col.dot)} aria-hidden /> {col.label}
                  <span className="tabular ml-auto text-xs font-semibold text-fg-subtle">{list.length}</span>
                </h2>
                <div className="grid gap-2">
                  {list.map((t) => (
                    <TaskCard key={t.id} t={t} showAssignee={isAdmin} onOpen={() => open(t.id)} onMove={(s) => void move(t, s)} />
                  ))}
                  {!list.length && <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">{tr('Пусто')}</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      </>}
      {isAdmin && <TaskForm open={createOpen} onOpenChange={setCreateOpen} people={people} onSaved={(id) => open(id)} />}
      <TaskDialog id={openId} onClose={() => open(null)} onMove={move} people={people} />
    </>
  );
}

function useAssignees(enabled: boolean) {
  const q = useQuery({
    queryKey: ['users', 'assignees'],
    enabled,
    staleTime: 60_000,
    queryFn: () => api<User[]>('/task-events/staff'),
  });
  return q.data ?? [];
}

function DueChip({ t }: { t: Pick<Task, 'dueAt' | 'overdue' | 'status'> }) {
  if (!t.dueAt) return null;
  const today = isToday(new Date(t.dueAt));
  const tone = t.status === 'done' ? 'neutral' : t.overdue ? 'danger' : today ? 'warning' : 'neutral';
  return (
    <Badge size="sm" tone={tone}>
      <AlarmClock /> {t.overdue && t.status !== 'done' ? tr('просрочено · ') : ''}
      {relativeDay(t.dueAt).toLowerCase()}, {time(t.dueAt)}
    </Badge>
  );
}

function TaskCard({ t, showAssignee, onOpen, onMove }: { t: Task; showAssignee: boolean; onOpen: () => void; onMove: (s: Status) => void }) {
  const next = NEXT[t.status];
  return (
    <Card className={cn('group p-3.5 transition-shadow hover:shadow-pop', t.overdue && t.status !== 'done' && 'border-danger/40')}>
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <div className="flex items-start gap-2">
          {t.priority === 'high' && <Flag className="mt-0.5 size-4 shrink-0 fill-danger text-danger" aria-label={tr('Срочно')} />}
          <span className={cn('min-w-0 flex-1 font-semibold leading-snug', t.status === 'done' && 'text-fg-muted line-through decoration-fg-subtle/50')}>
            {t.title}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <DueChip t={t} />
          {t.eventTitle && <Badge tone="brand">{t.eventTitle} · {t.eventDate && dateTime(t.eventDate)}</Badge>}
          {t.groupName && (
            <Badge size="sm" tone="outline">
              <LayoutGrid /> {t.groupName}
            </Badge>
          )}
          {t.studentName && (
            <Badge size="sm" tone="outline">
              <Users /> {t.studentName}
            </Badge>
          )}
          {t.comments > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-subtle">
              <MessageSquare className="size-3" /> {t.comments}
            </span>
          )}
        </div>
      </button>
      <div className="mt-3 flex items-center gap-2">
        {showAssignee && (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-fg-muted">
            <Avatar name={t.assigneeName} size={22} className="ring-0" />
            <span className="truncate">{t.assigneeName}</span>
          </span>
        )}
        {next ? (
          <Button size="sm" variant={next.to === 'done' ? 'success' : 'soft'} className={cn(!showAssignee && 'w-full')} onClick={() => onMove(next.to)}>
            {next.to === 'done' ? <CheckCircle2 /> : <ArrowRight />} {next.label}
          </Button>
        ) : (
          <Button size="sm" variant="ghost" className={cn(!showAssignee && 'ml-auto')} onClick={() => onMove('in_progress')}>
            <RotateCcw /> {tr('Вернуть')}
          </Button>
        )}
      </div>
    </Card>
  );
}

function TaskDialog({
  id,
  onClose,
  onMove,
  people,
}: {
  id: string | null;
  onClose: () => void;
  onMove: (t: Task, s: Status) => Promise<void>;
  people: User[];
}) {
  const user = useUser();
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  const qc = useQueryClient();
  const task = useQuery({ queryKey: ['task', id], enabled: !!id, queryFn: () => api<TaskDetails>(`/tasks/${id}`) });
  const [comment, setComment] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [edit, setEdit] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  useRealtimeEvent('tasks.changed', (p) => (p as { id: string }).id === id && void task.refetch());

  const t = task.data;
  const sendComment = async () => {
    if (!comment.trim() || !id) return;
    setSending(true);
    try {
      const r = await api<TaskDetails>(`/tasks/${id}/comments`, { method: 'POST', body: { text: comment } });
      qc.setQueryData(['task', id], r);
      setComment('');
      void qc.invalidateQueries({ queryKey: ['tasks'] }); void qc.invalidateQueries({queryKey:['task-events']});
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Комментарий не отправлен'));
    } finally {
      setSending(false);
    }
  };
  const remove = async () => {
    await api(`/tasks/${id}`, { method: 'DELETE' });
    toast.success(tr('Задача удалена'));
    setConfirmDelete(false);
    onClose();
    void qc.invalidateQueries({ queryKey: ['tasks'] }); void qc.invalidateQueries({queryKey:['task-events']});
  };

  return (
    <>
      <Dialog open={!!id && !edit} onOpenChange={(v) => !v && onClose()}>
        <DialogContent title={t?.title ?? tr('Задача')} size="lg">
          {task.isLoading ? (
            <div className="grid gap-3">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-24" />
            </div>
          ) : task.isError || !t ? (
            <ErrorState error={task.error} onRetry={() => task.refetch()} />
          ) : (
            <div className="grid gap-5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={t.status === 'done' ? 'success' : t.status === 'in_progress' ? 'warning' : 'info'} dot>
                  {COLUMNS.find((c) => c.status === t.status)!.label}
                </Badge>
                <Badge tone={PRIORITY[t.priority].tone}>
                  <Flag /> {PRIORITY[t.priority].label}
                </Badge>
                <DueChip t={t} />
          {t.eventTitle && <Badge tone="brand">{t.eventTitle} · {t.eventDate && dateTime(t.eventDate)}</Badge>}
              </div>
              {t.description && <p className="whitespace-pre-line text-[15px] leading-relaxed">{t.description}</p>}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-surface-2 p-3.5 text-sm">
                <div>
                  <dt className="text-xs text-fg-subtle">{tr('Исполнитель')}</dt>
                  <dd className="font-semibold">{t.assigneeName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-fg-subtle">{tr('Поставил(а)')}</dt>
                  <dd className="font-semibold">{t.createdByName}</dd>
                </div>
                {t.groupName && (
                  <div>
                    <dt className="text-xs text-fg-subtle">{tr('Группа')}</dt>
                    <dd className="font-semibold">{t.groupName}</dd>
                  </div>
                )}
                {t.studentName && (
                  <div>
                    <dt className="text-xs text-fg-subtle">{tr('Ребёнок')}</dt>
                    <dd className="font-semibold">{t.studentName}</dd>
                  </div>
                )}
                {t.completedAt && (
                  <div>
                    <dt className="text-xs text-fg-subtle">{tr('Выполнено')}</dt>
                    <dd className="font-semibold">{dateTime(t.completedAt)}</dd>
                  </div>
                )}
              </dl>

              <div className="flex flex-wrap gap-2">
                {NEXT[t.status] && (
                  <Button
                    variant={NEXT[t.status]!.to === 'done' ? 'success' : 'primary'}
                    onClick={() => void onMove({ ...t, comments: 0 }, NEXT[t.status]!.to).then(() => task.refetch())}
                  >
                    {NEXT[t.status]!.to === 'done' ? <CheckCircle2 /> : <ArrowRight />} {NEXT[t.status]!.label}
                  </Button>
                )}
                {t.status !== 'new' && (
                  <Button
                    variant="secondary"
                    onClick={() => void onMove({ ...t, comments: 0 }, t.status === 'done' ? 'in_progress' : 'new').then(() => task.refetch())}
                  >
                    <RotateCcw /> {t.status === 'done' ? tr('Вернуть в работу') : tr('Вернуть в новые')}
                  </Button>
                )}
                {isAdmin && (
                  <>
                    <Button variant="ghost" onClick={() => setEdit(true)}>
                      {tr('Изменить')}
                    </Button>
                    <Button variant="danger-soft" className="ml-auto" onClick={() => setConfirmDelete(true)} aria-label={tr('Удалить задачу')}>
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>

              <section>
                <h3 className="mb-2 text-sm font-bold">{tr('Комментарии')}</h3>
                <ul className="grid gap-3">
                  {t.comments.map((c) => (
                    <li key={c.id} className="flex gap-2.5">
                      <Avatar name={c.authorName} size={30} className="ring-0" />
                      <div className="min-w-0 flex-1 rounded-xl bg-surface-2 px-3 py-2">
                        <div className="text-xs">
                          <span className="font-bold">{c.authorName}</span> <span className="text-fg-subtle">· {dateTime(c.createdAt)}</span>
                        </div>
                        <p className="mt-0.5 whitespace-pre-line text-sm">{c.text}</p>
                      </div>
                    </li>
                  ))}
                  {!t.comments.length && (
                    <li className="text-[13px] text-fg-subtle">{tr('Пока нет комментариев. Уточните детали или напишите, что сделано.')}</li>
                  )}
                </ul>
                <div className="mt-3 flex items-end gap-2">
                  <Textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={tr('Комментарий…')}
                    rows={2}
                    aria-label={tr('Комментарий')}
                    className="min-h-0"
                  />
                  <Button onClick={() => void sendComment()} loading={sending} disabled={!comment.trim()}>
                    {tr('Отправить')}
                  </Button>
                </div>
              </section>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {isAdmin && t && (
        <TaskForm
          open={edit}
          onOpenChange={setEdit}
          people={people}
          initial={t}
          onSaved={() => {
            void task.refetch();
          }}
        />
      )}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={tr('Удалить задачу?')}
        description={tr('Исполнитель больше не увидит её.')}
        confirmText={tr('Удалить')}
        tone="danger"
        onConfirm={() => void remove()}
      />
    </>
  );
}

const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function TaskForm({
  open,
  onOpenChange,
  people,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  people: User[];
  initial?: TaskDetails;
  onSaved: (id: string) => void;
}) {
  const qc = useQueryClient();
  const groups = useGroups();
  const empty = { title: '', description: '', assigneeId: '', priority: 'normal' as Priority, dueAt: '', groupId: '' };
  const [f, setF] = React.useState(empty);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setF(
      initial
        ? {
            title: initial.title,
            description: initial.description ?? '',
            assigneeId: initial.assigneeId,
            priority: initial.priority,
            dueAt: toLocalInput(initial.dueAt),
            groupId: initial.groupId ?? '',
          }
        : empty,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial]);

  const groupList = (groups.data?.items ?? []).filter((g) => !f.assigneeId || g.mentorId === f.assigneeId || g.id === f.groupId);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!f.title.trim()) e.title = tr('Напишите, что нужно сделать');
    if (initial?.eventTitle && !f.dueAt) return toast.error('Укажите дедлайн');
    if (!f.assigneeId) e.assigneeId = tr('Выберите исполнителя');
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    const body = {
      title: f.title,
      description: f.description || null,
      assigneeId: f.assigneeId,
      priority: f.priority,
      dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : null,
      groupId: f.groupId || null,
    };
    try {
      const r = initial
        ? await api<TaskDetails>(`/tasks/${initial.id}`, { method: 'PATCH', body })
        : await api<TaskDetails>('/tasks', { method: 'POST', body });
      toast.success(initial ? tr('Задача сохранена') : tr('Задача поставлена'), {
        description: initial ? undefined : tr('{0} получит уведомление', r.assigneeName),
      });
      void qc.invalidateQueries({ queryKey: ['tasks'] }); void qc.invalidateQueries({queryKey:['task-events']});
      onOpenChange(false);
      onSaved(r.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Не удалось сохранить'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={initial ? tr('Изменить задачу') : tr('Новая задача')}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button onClick={() => void save()} loading={saving}>
              {initial ? tr('Сохранить') : tr('Поставить задачу')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Что сделать')} htmlFor="t-title" required error={errors.title}>
            <Input
              id="t-title"
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              maxLength={200}
              placeholder={tr('Например: проверить наборы в кабинете 2')}
              autoFocus
            />
          </Field>
          <Field label={tr('Подробности')} htmlFor="t-desc">
            <Textarea id="t-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={3} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr('Исполнитель')} htmlFor="t-who" required error={errors.assigneeId}>
              <NativeSelect id="t-who" value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
                <option value="">{tr('Выберите…')}</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Срок')} htmlFor="t-due" hint={tr('Напомним за сутки и при просрочке')}>
              <Input id="t-due" type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} />
            </Field>
          </div>
          <Field label={tr('Приоритет')}>
            <Segmented
              value={f.priority}
              onChange={(v) => setF({ ...f, priority: v })}
              options={(Object.keys(PRIORITY) as Priority[]).map((p) => ({ value: p, label: PRIORITY[p].label }))}
            />
          </Field>
          <Field label={tr('Группа')} htmlFor="t-group" hint={tr('Необязательно')}>
            <NativeSelect id="t-group" value={f.groupId} onChange={(e) => setF({ ...f, groupId: e.target.value })}>
              <option value="">{tr('Без группы')}</option>
              {groupList.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
