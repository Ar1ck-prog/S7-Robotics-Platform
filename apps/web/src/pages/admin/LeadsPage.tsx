import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Check, Copy, Inbox, MessageCircle, Phone, Plus, RefreshCw, Sparkles, Trash2, UserPlus, WandSparkles, X } from 'lucide-react';
import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ErrorState, PageHeader } from '@/components/ui/data';
import { Field, Input, NativeSelect, SearchInput, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { LEAD_GOALS, type LeadGoal, useAi } from '@/lib/ai';
import { api, ApiError } from '@/lib/api';
import { useDiscounts, useTariffs } from '@/lib/finance';
import { ago, dateTime, money, phone, relativeDay, time } from '@/lib/format';
import { useCourses, useGroups, useLessons } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

type Status = 'new' | 'contacted' | 'trial' | 'contract' | 'rejected';
interface Lead {
  id: string;
  name: string;
  phone: string;
  childName: string | null;
  childAge: number | null;
  source: string;
  status: Status;
  comment: string | null;
  courseId: string | null;
  courseName: string | null;
  responsibleName: string | null;
  trialLessonId: string | null;
  trialAt: string | null;
  trialGroupName: string | null;
  userId: string | null;
  studentId: string | null;
  rejectReason: string | null;
  statusChangedAt: string | null;
  createdAt: string;
}

const COLUMNS: { status: Status; label: string; dot: string; hint: string }[] = [
  { status: 'new', label: tr('Новые'), dot: 'bg-info', hint: tr('Позвонить в течение дня') },
  { status: 'contacted', label: tr('Связались'), dot: 'bg-violet-500', hint: tr('Думают или выбирают время') },
  { status: 'trial', label: tr('Пробное'), dot: 'bg-warning', hint: tr('Записаны на пробное занятие') },
  { status: 'contract', label: tr('Договор'), dot: 'bg-success', hint: tr('Стали учениками') },
  { status: 'rejected', label: tr('Отказ'), dot: 'bg-slate-400', hint: '' },
];
const SOURCES = ['Instagram', 'Сайт', 'Звонок', 'Рекомендация', '2ГИС', 'Регистрация в приложении', 'Другое']; // i18n-ignore: stored values; shown through tr()
const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Не получилось'));

export default function LeadsPage() {
  const qc = useQueryClient();
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState<Lead | 'new' | null>(null);
  const [params, setParams] = useSearchParams();
  // «Новая заявка» from the command palette
  React.useEffect(() => {
    if (params.get('new')) {
      setOpen('new');
      setParams({}, { replace: true });
    }
  }, [params, setParams]);
  const [drag, setDrag] = React.useState<{ id: string; over: Status | null } | null>(null);
  const list = useQuery({ queryKey: ['leads'], queryFn: () => api<Lead[]>('/leads') });
  const leads = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    return (list.data ?? []).filter((l) => !s || [l.name, l.childName, l.phone].some((x) => x?.toLowerCase().includes(s)));
  }, [list.data, q]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['leads'] });

  const move = async (l: Lead, status: Status) => {
    if (l.status === status) return;
    if (status === 'contract') return setOpen(l); // conversion goes through the dialog
    if (status === 'rejected') return setOpen({ ...l, status: 'rejected' });
    qc.setQueryData<Lead[]>(['leads'], (old) => old?.map((x) => (x.id === l.id ? { ...x, status } : x)));
    try {
      await api(`/leads/${l.id}`, { method: 'PATCH', body: { status } });
    } catch (e) {
      toast.error(errText(e));
    }
    refresh();
  };

  return (
    <>
      <PageHeader
        title={tr('Заявки')}
        description={tr('Воронка от первого звонка до договора. Перетаскивайте карточки между колонками.')}
        actions={
          <>
            <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Имя или телефон')} className="w-56" />
            <Button onClick={() => setOpen('new')}>
              <Plus /> {tr('Заявка')}
            </Button>
          </>
        }
      />
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : (
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 2xl:grid 2xl:grid-cols-5 2xl:overflow-visible">
          {COLUMNS.map((col) => {
            const items = leads.filter((l) => l.status === col.status);
            return (
              <section
                key={col.status}
                className={cn(
                  'flex w-[272px] min-w-0 shrink-0 snap-start flex-col rounded-2xl border border-transparent bg-surface-2/60 p-2 transition-colors 2xl:w-auto',
                  drag?.over === col.status && 'border-brand-500/50 bg-primary-soft/50',
                )}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (drag && drag.over !== col.status) setDrag({ ...drag, over: col.status });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const l = list.data?.find((x) => x.id === drag?.id);
                  setDrag(null);
                  if (l) move(l, col.status);
                }}
              >
                <header className="flex items-center gap-2 px-2 pb-2 pt-1">
                  <span className={cn('size-2 rounded-full', col.dot)} />
                  <h2 className="flex-1 text-sm font-bold text-fg">{col.label}</h2>
                  <span className="tabular text-xs font-semibold text-fg-subtle">{items.length}</span>
                </header>
                <div className="grid min-h-24 grid-cols-1 content-start gap-2">
                  {list.isLoading
                    ? Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)
                    : items.map((l) => (
                        <LeadCard
                          key={l.id}
                          lead={l}
                          dragging={drag?.id === l.id}
                          onOpen={() => setOpen(l)}
                          onDragStart={() => setDrag({ id: l.id, over: null })}
                          onDragEnd={() => setDrag(null)}
                        />
                      ))}
                  {!list.isLoading && items.length === 0 && (
                    <p className="rounded-xl border border-dashed border-line px-3 py-5 text-center text-xs text-fg-subtle">{col.hint || tr('Пусто')}</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <LeadDialog value={open} onClose={() => setOpen(null)} onChanged={refresh} />
    </>
  );
}

function LeadCard({
  lead: l,
  dragging,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  lead: Lead;
  dragging: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  return (
    <Card
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      className={cn('cursor-pointer p-3 transition-[box-shadow,opacity,transform] hover:shadow-pop active:scale-[0.99]', dragging && 'opacity-40')}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-fg">{l.childName ?? tr('Ребёнок не указан')}</div>
          <div className="truncate text-xs text-fg-subtle">
            {l.childAge ? tr('{0} лет · ', l.childAge) : ''}
            {l.courseName ?? tr('курс не выбран')}
          </div>
        </div>
        <Badge size="sm" tone="outline" className="max-w-[45%] shrink-0" title={tr(l.source)}>
          <span className="truncate">{tr(l.source)}</span>
        </Badge>
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-xs text-fg-muted">
        <Phone className="size-3 shrink-0" />
        <span className="truncate">{l.name}</span>
      </div>
      {l.status==='trial'&&!l.trialAt&&<div className="mt-2 rounded-lg bg-warning-soft p-2 text-xs font-semibold text-warning">Назначьте урок</div>}
      {l.trialAt && l.status === 'trial' && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-warning-soft px-2 py-1 text-xs font-semibold text-warning">
          <CalendarCheck className="size-3.5" /> {relativeDay(l.trialAt)}, {time(l.trialAt)}
        </div>
      )}
      {l.rejectReason && l.status === 'rejected' && <div className="mt-2 text-xs text-fg-subtle">{l.rejectReason}</div>}
      {l.comment && l.status !== 'rejected' && <p className="mt-2 line-clamp-2 text-xs text-fg-subtle">{l.comment}</p>}
      <div className="mt-2 text-[11px] text-fg-subtle">{ago(l.createdAt)}</div>
    </Card>
  );
}

/* ---------------- dialog: details, trial, conversion, rejection ---------------- */

function LeadDialog({ value, onClose, onChanged }: { value: Lead | 'new' | null; onClose: () => void; onChanged: () => void }) {
  const lead = value && value !== 'new' ? value : null;
  const courses = useCourses();
  const [mode, setMode] = React.useState<'details' | 'trial' | 'convert' | 'reject' | 'reply' | 'done'>('details');
  const ai = useAi();
  const [f, setF] = React.useState({ name: '', phone: '', childName: '', childAge: '', source: 'Instagram', courseId: '', comment: '' });
  const [busy, setBusy] = React.useState(false);
  const [removeOpen, setRemoveOpen] = React.useState(false);
  const [result, setResult] = React.useState<{ studentId: string; contract: { number: string } | null; invite: { url: string } | null } | null>(null);
  const navigate = useNavigate();

  React.useEffect(() => {
    if (!value) return;
    setResult(null);
    setMode(lead?.status === 'rejected' && !lead.rejectReason ? 'reject' : 'details');
    setF(
      lead
        ? {
            name: lead.name,
            phone: lead.phone,
            childName: lead.childName ?? '',
            childAge: lead.childAge ? String(lead.childAge) : '',
            source: lead.source,
            courseId: lead.courseId ?? '',
            comment: lead.comment ?? '',
          }
        : { name: '', phone: '+7', childName: '', childAge: '', source: 'Instagram', courseId: '', comment: '' },
    );
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = {
        ...f,
        childName: f.childName || null,
        childAge: f.childAge ? Number(f.childAge) : null,
        courseId: f.courseId || null,
        comment: f.comment || null,
      };
      await api(lead ? `/leads/${lead.id}` : '/leads', { method: lead ? 'PATCH' : 'POST', body });
      toast.success(lead ? tr('Сохранено') : tr('Заявка добавлена'));
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === 'trial'
      ? tr('Запись на пробное')
      : mode === 'convert'
        ? tr('Оформить ученика')
        : mode === 'reject'
          ? tr('Отказ')
          : mode === 'reply'
            ? tr('Сообщение родителю')
            : mode === 'done'
              ? tr('Готово!')
              : lead
                ? (lead.childName ?? lead.name)
                : tr('Новая заявка');

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size={mode === 'convert' ? 'lg' : 'md'}
        title={title}
        description={lead && mode === 'details' ? `${lead.name} · ${phone(lead.phone)}` : undefined}
      >
        {mode === 'details' && (
          <form onSubmit={save} className="grid gap-4">
            {lead && lead.status !== 'contract' && lead.status !== 'rejected' && (
              <div className="grid grid-cols-3 gap-2">
                <Button type="button" variant="soft" onClick={() => setMode('trial')}>
                  <CalendarCheck /> {tr('Пробное')}
                </Button>
                <Button type="button" variant="success" onClick={() => setMode('convert')}>
                  <UserPlus /> {tr('Оформить')}
                </Button>
                <Button type="button" variant="danger-soft" onClick={() => setMode('reject')}>
                  <X /> {tr('Отказ')}
                </Button>
              </div>
            )}
            {lead && ai.enabled && lead.status !== 'contract' && (
              <Button type="button" variant="soft" className="ai-shimmer" onClick={() => setMode('reply')}>
                <WandSparkles /> {tr('Написать сообщение с ИИ')}
              </Button>
            )}
            {lead?.trialAt && (
              <p className="rounded-xl bg-warning-soft px-4 py-2.5 text-sm text-warning">
                {tr('Пробное:')} {dateTime(lead.trialAt)} · {lead.trialGroupName}
              </p>
            )}
            {lead?.studentId && (
              <Button type="button" variant="secondary" onClick={() => navigate(`/admin/students/${lead.studentId}`)}>
                {tr('Открыть карточку ученика')}
              </Button>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr('Родитель')} required>
                <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} />
              </Field>
              <Field label={tr('Телефон')} required>
                <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} required />
              </Field>
              <Field label={tr('Ребёнок')}>
                <Input value={f.childName} onChange={(e) => setF({ ...f, childName: e.target.value })} />
              </Field>
              <Field label={tr('Возраст')}>
                <Input type="number" min={3} max={18} value={f.childAge} onChange={(e) => setF({ ...f, childAge: e.target.value })} />
              </Field>
              <Field label={tr('Источник')}>
                <NativeSelect value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
                  {(SOURCES.includes(f.source) ? SOURCES : [f.source, ...SOURCES]).map((s) => (
                    <option key={s} value={s}>
                      {tr(s)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={tr('Интересует курс')}>
                <NativeSelect value={f.courseId} onChange={(e) => setF({ ...f, courseId: e.target.value })}>
                  <option value="">{tr('Не выбран')}</option>
                  {(courses.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <Field label={tr('Комментарий')}>
              <Textarea rows={3} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} />
            </Field>
            <div className="flex items-center justify-between gap-2">
              {lead ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setRemoveOpen(true)}>
                  <Trash2 /> {tr('Удалить')}
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                {lead && (
                  <Button type="button" variant="secondary" asChild>
                    <a href={`tel:${lead.phone}`}>
                      <Phone /> {tr('Позвонить')}
                    </a>
                  </Button>
                )}
                <Button type="submit" loading={busy}>
                  {tr('Сохранить')}
                </Button>
              </div>
            </div>
            <ConfirmDialog
              open={removeOpen}
              onOpenChange={setRemoveOpen}
              tone="danger"
              title={tr('Удалить заявку?')}
              confirmText={tr('Удалить')}
              onConfirm={async () => {
                await api(`/leads/${lead!.id}`, { method: 'DELETE' }).catch((e) => toast.error(errText(e)));
                setRemoveOpen(false);
                onChanged();
                onClose();
              }}
            />
          </form>
        )}
        {mode === 'trial' && lead && (
          <TrialPicker
            lead={lead}
            onBack={() => setMode('details')}
            onDone={() => {
              onChanged();
              onClose();
            }}
          />
        )}
        {mode === 'convert' && lead && (
          <ConvertForm
            lead={lead}
            onBack={() => setMode('details')}
            onDone={(r) => {
              setResult(r);
              setMode('done');
              onChanged();
            }}
          />
        )}
        {mode === 'reply' && lead && <LeadReply lead={lead} onBack={() => setMode('details')} />}
        {mode === 'reject' && lead && <RejectForm lead={lead} onBack={() => setMode('details')} onDone={() => (onChanged(), onClose())} />}
        {mode === 'done' && result && (
          <div className="grid gap-4 text-center">
            <div className="mx-auto grid size-16 place-items-center rounded-full bg-success-soft text-success">
              <Check className="size-8" />
            </div>
            <p className="text-sm text-fg-muted">
              {tr('Ребёнок добавлен в группу')}
              {result.contract ? tr(', договор {0} активирован и выставлено начисление', result.contract.number) : ''}.
            </p>
            {result.invite && (
              <div className="rounded-xl border border-line bg-surface-2/60 p-3 text-left">
                <div className="mb-1 text-xs font-semibold text-fg-subtle">{tr('Ссылка-приглашение для родителя')}</div>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate text-xs text-fg">{result.invite.url}</code>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => navigator.clipboard.writeText(result.invite!.url).then(() => toast.success(tr('Ссылка скопирована')))}
                  >
                    <Copy /> {tr('Копировать')}
                  </Button>
                </div>
              </div>
            )}
            <div className="flex justify-center gap-2">
              <Button variant="secondary" onClick={onClose}>
                {tr('Закрыть')}
              </Button>
              <Button onClick={() => navigate(`/admin/students/${result.studentId}`)}>{tr('Карточка ученика')}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A WhatsApp-ready message drafted by the assistant for the lead's current stage; the admin edits and sends it. */
function LeadReply({ lead, onBack }: { lead: Lead; onBack: () => void }) {
  const [goal, setGoal] = React.useState<LeadGoal>('auto');
  const [text, setText] = React.useState('');
  const draft = useMutation({
    mutationFn: (g: LeadGoal) => api<{ goal: LeadGoal; text: string }>(`/ai/leads/${lead.id}/reply`, { method: 'POST', body: { goal: g } }),
    onSuccess: (r) => setText(r.text),
    onError: (e) => toast.error(errText(e)),
  });
  const run = draft.mutate;
  // one paid draft on open, also under StrictMode's double effects
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    run('auto');
  }, [run]);
  const digits = lead.phone.replace(/\D/g, '');

  return (
    <div className="grid gap-4">
      <Field label={tr('О чём написать')}>
        <NativeSelect
          value={goal}
          onChange={(e) => {
            const g = e.target.value as LeadGoal;
            setGoal(g);
            draft.mutate(g);
          }}
        >
          {LEAD_GOALS.map((g) => (
            <option key={g.value} value={g.value}>
              {g.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field
        label={tr('Текст сообщения')}
        hint={tr('ИИ видит только имена, возраст, курс и этап заявки — без телефонов и фамилий. Проверьте текст перед отправкой.')}
      >
        {draft.isPending && !text ? (
          <div className="grid gap-2 rounded-xl border border-line p-3" aria-busy>
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : (
          <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} className={cn(draft.isPending && 'opacity-60')} />
        )}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          {tr('Назад')}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => draft.mutate(goal)} loading={draft.isPending} className="ml-auto">
          <RefreshCw /> {tr('Другой вариант')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!text.trim()}
          onClick={() => navigator.clipboard.writeText(text).then(() => toast.success(tr('Текст скопирован')))}
        >
          <Copy /> {tr('Копировать')}
        </Button>
        <Button size="sm" variant="success" asChild className={cn('w-full sm:w-auto', !text.trim() && 'pointer-events-none opacity-50')}>
          <a
            href={`https://wa.me/${digits}?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noreferrer"
            aria-disabled={!text.trim()}
            tabIndex={text.trim() ? undefined : -1}
          >
            <MessageCircle /> {tr('В WhatsApp')}
          </a>
        </Button>
      </div>
    </div>
  );
}

function TrialPicker({ lead, onBack, onDone }: { lead: Lead; onBack: () => void; onDone: () => void }) {
  const groups = useGroups();
  const [groupId, setGroupId] = React.useState('');
  // the API takes calendar days of the centre, not timestamps
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' });
  const [from, to] = React.useMemo(() => [day(0), day(21)], []);
  const lessons = useLessons({ from, to, groupId }, !!groupId);
  const [busy, setBusy] = React.useState<string | null>(null);
  const options = (groups.data?.items ?? []).filter((g) => !lead.courseId || g.courseId === lead.courseId);
  const now = Date.now();
  const list = (lessons.data ?? []).filter((l) => l.status === 'planned' && l.mentorId && new Date(l.startsAt).getTime() > now).slice(0, 12);
  return (
    <div className="grid gap-4">
      <Field label={tr('Группа')} hint={lead.courseName ? tr('Показаны группы курса «{0}»', lead.courseName) : undefined}>
        <NativeSelect value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">{tr('Выберите группу')}</option>
          {(options.length ? options : (groups.data?.items ?? [])).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} · {g.studentsCount ?? 0}/{g.capacity}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {groupId &&
        (lessons.isLoading ? (
          <Skeleton className="h-32" />
        ) : list.length === 0 ? (
          <p className="text-sm text-fg-subtle">В ближайшие 3 недели нет занятий с назначенным ментором.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((l) => (
              <li key={l.id}>
                <button
                  disabled={!!busy}
                  className="flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition hover:border-brand-500 hover:bg-primary-soft/40 disabled:opacity-60"
                  onClick={async () => {
                    setBusy(l.id);
                    try {
                      await api(`/leads/${lead.id}/trial`, { body: { lessonId: l.id } });
                      toast.success(tr('Записали на {0}, {1}', relativeDay(l.startsAt).toLowerCase(), time(l.startsAt)));
                      onDone();
                    } catch (e) {
                      toast.error(errText(e));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  <CalendarCheck className="size-5 text-primary" />
                  <span>
                    <span className="block text-sm font-semibold text-fg">{relativeDay(l.startsAt)}</span>
                    <span className="block text-xs text-fg-subtle">{time(l.startsAt)} · {l.mentorName}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
      <div>
        <Button variant="ghost" onClick={onBack}>
          {tr('Назад')}
        </Button>
      </div>
    </div>
  );
}

function ConvertForm({
  lead,
  onBack,
  onDone,
}: {
  lead: Lead;
  onBack: () => void;
  onDone: (r: { studentId: string; contract: { number: string } | null; invite: { url: string } | null }) => void;
}) {
  const groups = useGroups({ status: 'active' });
  const tariffs = useTariffs();
  const discounts = useDiscounts();
  const [f, setF] = React.useState({
    childName: lead.childName ?? '',
    birthDate: '',
    groupId: '',
    relation: 'mother',
    tariffId: '',
    discountId: '',
    startDate: new Date().toLocaleDateString('sv-SE'),
  });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (f.groupId || !groups.data) return;
    const g = lead.trialLessonId ? groups.data.items.find((x) => x.name === lead.trialGroupName) : groups.data.items.find((x) => x.courseId === lead.courseId);
    if (g) setF((x) => ({ ...x, groupId: g.id }));
  }, [groups.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const group = groups.data?.items.find((g) => g.id === f.groupId);
  React.useEffect(() => {
    if (!group || !tariffs.data) return;
    const t = tariffs.data.find((x) => x.isActive && x.courseId === group.courseId);
    setF((x) => ({ ...x, tariffId: t?.id ?? x.tariffId }));
  }, [group?.id, tariffs.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.groupId) return toast.error(tr('Выберите группу'));
    setBusy(true);
    try {
      const r = await api<{ studentId: string; contract: { number: string } | null; invite: { url: string } | null }>(`/leads/${lead.id}/convert`, {
        body: { ...f, birthDate: f.birthDate || null, tariffId: f.tariffId || null, discountId: f.discountId || null },
      });
      toast.success(tr('Ученик оформлен'));
      onDone(r);
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <p className="flex items-start gap-2 rounded-xl bg-primary-soft/60 px-4 py-3 text-sm text-fg-muted sm:col-span-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
        {tr('Одним действием: аккаунт родителя (')}
        {lead.name}, {phone(lead.phone)}
        {tr('), ребёнок в группе и активный договор с первым начислением.')}
      </p>
      <Field label={tr('ФИО ребёнка')} required>
        <Input value={f.childName} onChange={(e) => setF({ ...f, childName: e.target.value })} required minLength={2} />
      </Field>
      <Field label={tr('Дата рождения')}>
        <Input type="date" value={f.birthDate} onChange={(e) => setF({ ...f, birthDate: e.target.value })} />
      </Field>
      <Field label={tr('Группа')} required>
        <NativeSelect value={f.groupId} onChange={(e) => setF({ ...f, groupId: e.target.value })}>
          <option value="">{tr('Выберите')}</option>
          {(groups.data?.items ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label={tr('Кем приходится')}>
        <NativeSelect value={f.relation} onChange={(e) => setF({ ...f, relation: e.target.value })}>
          <option value="mother">{tr('Мама')}</option>
          <option value="father">{tr('Папа')}</option>
          <option value="guardian">{tr('Опекун')}</option>
          <option value="other">{tr('Другое')}</option>
        </NativeSelect>
      </Field>
      <Field label={tr('Тариф')} hint={tr('Пусто — без договора, оформите позже')}>
        <NativeSelect value={f.tariffId} onChange={(e) => setF({ ...f, tariffId: e.target.value })}>
          <option value="">{tr('Без договора')}</option>
          {(tariffs.data ?? [])
            .filter((t) => t.isActive)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} — {money(t.price)}
              </option>
            ))}
        </NativeSelect>
      </Field>
      <Field label={tr('Скидка')}>
        <NativeSelect value={f.discountId} onChange={(e) => setF({ ...f, discountId: e.target.value })} disabled={!f.tariffId}>
          <option value="">{tr('Без скидки')}</option>
          {(discounts.data ?? [])
            .filter((d) => d.isActive)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </NativeSelect>
      </Field>
      <Field label={tr('Начало занятий')}>
        <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
      </Field>
      <div className="flex items-end justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          {tr('Назад')}
        </Button>
        <Button type="submit" variant="success" loading={busy}>
          <UserPlus /> {tr('Оформить')}
        </Button>
      </div>
    </form>
  );
}

function RejectForm({ lead, onBack, onDone }: { lead: Lead; onBack: () => void; onDone: () => void }) {
  const REASONS = ['Дорого', 'Далеко ездить', 'Не подошло расписание', 'Выбрали другой кружок', 'Ребёнок передумал', 'Не дозвонились']; // i18n-ignore: stored values
  const [reason, setReason] = React.useState(lead.rejectReason ?? '');
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setReason(r)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-sm transition',
              reason === r ? 'border-brand-500 bg-primary-soft text-fg' : 'border-line text-fg-muted hover:border-line-strong',
            )}
          >
            {tr(r)}
          </button>
        ))}
      </div>
      <Field label={tr('Причина')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Или своими словами')} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onBack}>
          {tr('Назад')}
        </Button>
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/leads/${lead.id}`, { method: 'PATCH', body: { status: 'rejected', rejectReason: reason || null } });
              toast.success(tr('Заявка закрыта'));
              onDone();
            } catch (e) {
              toast.error(errText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Inbox /> {tr('Закрыть заявку')}
        </Button>
      </div>
    </div>
  );
}
