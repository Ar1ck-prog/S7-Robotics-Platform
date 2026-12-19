import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck2, Check, ChevronDown, Clock, Gamepad2, Lightbulb, ListOrdered, RotateCcw, Search, Sparkles, Users } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface SessionStudent {
  studentId: string;
  fullName: string;
  /** The child's own program lesson at this session (group's + shift). */
  number: number | null;
  shift: number;
  isNew: boolean;
}

export interface ProgramOverview {
  programId: string | null;
  programName: string | null;
  description: string | null;
  current: number | null;
  scheduled: number | null;
  manual: number | null;
  canPick: boolean;
  lessons: { number: number; topic: string; hasQuiz: boolean; heldAt: string | null }[];
  students?: SessionStudent[];
}

interface Outline {
  number: number;
  topic: string;
  goals: string | null;
  plan: { title: string; minutes: number }[];
  hasQuiz: boolean;
}

/**
 * The group's whole program on the mentor's lesson screen: held lessons ticked, the one the schedule gives today
 * marked, and «teach this one today» on any lesson — the following sessions continue from the chosen one.
 */
export const programQuery = (lessonId: string) => ({
  queryKey: ['lesson-program', lessonId],
  queryFn: () => api<ProgramOverview>(`/lessons/${lessonId}/program`),
});

export function ProgramPicker({ lessonId }: { lessonId: string }) {
  const qc = useQueryClient();
  const q = useQuery(programQuery(lessonId));
  const [open, setOpen] = React.useState<number | null>(null);
  const [filter, setFilter] = React.useState('');
  const [expanded, setExpanded] = React.useState(false);
  const listRef = React.useRef<HTMLOListElement>(null);

  const pick = useMutation({
    mutationFn: (number: number | null) => api<ProgramOverview>(`/lessons/${lessonId}/program-pick`, { method: 'POST', body: { number } }),
    onSuccess: (data, number) => {
      qc.setQueryData(['lesson-program', lessonId], data);
      qc.invalidateQueries({ queryKey: ['workspace', lessonId] });
      qc.invalidateQueries({ queryKey: ['lesson-methodology', lessonId] });
      qc.invalidateQueries({ queryKey: ['day'] });
      setOpen(null);
      toast.success(number == null ? tr('Вернули урок по расписанию: {0}', data.current ?? '—') : tr('Сегодня проводим урок {0}. Следующие занятия пойдут дальше по порядку', number));
    },
    onError: (e) => toast.error((e as Error).message),
  });

  // scroll the list to today's lesson once
  React.useEffect(() => {
    if (!q.data?.current || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-n="${q.data.current}"]`);
    if (el) listRef.current.scrollTop = Math.max(0, el.offsetTop - listRef.current.offsetTop - 80);
  }, [q.data?.current, expanded]);

  if (q.isLoading) return <Skeleton className="h-40 rounded-2xl" />;
  const d = q.data;
  if (!d || !d.programId || !d.lessons.length) return null;

  const needle = filter.trim().toLowerCase();
  const rows = d.lessons.filter((l) => !needle || String(l.number) === needle || l.topic.toLowerCase().includes(needle));
  const heldCount = d.lessons.filter((l) => l.heldAt).length;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4 sm:p-5">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-fg [&_svg]:size-5">
          <ListOrdered />
        </span>
        <div className="min-w-0 flex-[1_1_220px]">
          <h3 className="font-bold">{tr('Программа группы · {0}', d.programName ?? '')}</h3>
          <p className="text-sm text-fg-muted">
            {tr('Пройдено {0} из {1}.', heldCount, d.lessons.length)}{' '}
            {d.manual != null
              ? tr('Сегодня выбран урок {0}, по расписанию был {1}.', d.current ?? '—', d.scheduled ?? '—')
              : tr('Сегодня по расписанию урок {0}.', d.current ?? '—')}
          </p>
        </div>
        {d.manual != null && d.canPick && (
          <Button variant="secondary" size="sm" loading={pick.isPending && pick.variables == null} onClick={() => pick.mutate(null)}>
            <RotateCcw /> {tr('Вернуть по расписанию')}
          </Button>
        )}
      </div>

      <StudentLessons lessonId={lessonId} d={d} />

      {d.description && (
        <details className="group border-b border-line px-4 py-3 sm:px-5">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            <Lightbulb className="size-4 text-warning" /> {tr('Советы для учителя по программе')}
            <ChevronDown className="ml-auto size-4 text-fg-subtle transition-transform group-open:rotate-180" />
          </summary>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-fg-muted">{d.description}</p>
        </details>
      )}

      <div className="flex items-center gap-2 px-4 pt-3 sm:px-5">
        <label className="flex h-9 flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm focus-within:border-brand-500">
          <Search className="size-4 text-fg-subtle" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={tr('Номер или тема урока')}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-subtle"
          />
        </label>
        <Button variant="ghost" size="sm" onClick={() => setExpanded((v) => !v)}>
          {expanded ? tr('Свернуть') : tr('Все уроки')}
        </Button>
      </div>

      <ol ref={listRef} className={cn('mt-2 grid gap-1 overflow-y-auto px-2 pb-3 sm:px-3', expanded || needle ? 'max-h-[28rem]' : 'max-h-64')}>
        {rows.map((l) => {
          const today = l.number === d.current;
          const scheduled = l.number === d.scheduled && d.manual != null;
          return (
            <li key={l.number} data-n={l.number}>
              <button
                type="button"
                onClick={() => setOpen(l.number)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-surface-2',
                  today && 'bg-primary-soft hover:bg-primary-soft',
                )}
              >
                <span
                  className={cn(
                    'tabular grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold',
                    today ? 'bg-primary text-white' : l.heldAt ? 'bg-success-soft text-success' : 'bg-surface-2 text-fg-muted',
                  )}
                >
                  {l.heldAt && !today ? <Check className="size-4" /> : l.number}
                </span>
                <span className={cn('min-w-0 flex-1 truncate text-sm', today ? 'font-bold text-fg' : l.heldAt ? 'text-fg-muted' : 'text-fg')}>
                  {l.heldAt && !today && <span className="tabular mr-1 text-fg-subtle">{l.number}.</span>}
                  {l.topic}
                </span>
                {l.hasQuiz && <Gamepad2 className="size-4 shrink-0 text-fg-subtle" aria-label={tr('есть квиз')} />}
                {today && (
                  <Badge tone="brand" size="sm">
                    <CalendarCheck2 /> {tr('сегодня')}
                  </Badge>
                )}
                {scheduled && (
                  <Badge tone="outline" size="sm">
                    <Clock /> {tr('по расписанию')}
                  </Badge>
                )}
              </button>
            </li>
          );
        })}
        {!rows.length && <li className="px-2 py-4 text-sm text-fg-subtle">{tr('Ничего не нашлось')}</li>}
      </ol>

      {open != null && (
        <OutlineDialog
          lessonId={lessonId}
          number={open}
          isToday={open === d.current}
          heldAt={d.lessons.find((l) => l.number === open)?.heldAt ?? null}
          canPick={d.canPick}
          picking={pick.isPending}
          onPick={() => pick.mutate(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </Card>
  );
}

/**
 * Each child of the session with the program lesson they go through today. A new child can start from lesson 1
 * (or any other) while the group keeps its own; the choice carries on to the following sessions.
 */
function StudentLessons({ lessonId, d }: { lessonId: string; d: ProgramOverview }) {
  const qc = useQueryClient();
  const kids = d.students ?? [];
  const pick = useMutation({
    mutationFn: (v: { studentId: string; number: number | null }) =>
      api<ProgramOverview>(`/lessons/${lessonId}/program-pick-student`, { method: 'POST', body: v }),
    onSuccess: (data, v) => {
      qc.setQueryData(['lesson-program', lessonId], data);
      qc.invalidateQueries({ queryKey: ['lesson-methodology', lessonId] });
      const name = data.students?.find((k) => k.studentId === v.studentId)?.fullName ?? '';
      toast.success(v.number == null ? tr('{0} снова идёт вместе с группой', name) : tr('{0} сегодня проходит урок {1}, дальше пойдёт по порядку', name, v.number));
    },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!kids.length || d.current == null || !d.canPick) return null;

  const tracks = new Map<number, number>();
  for (const k of kids) if (k.number != null) tracks.set(k.number, (tracks.get(k.number) ?? 0) + 1);
  const split = tracks.size > 1;
  const fresh = kids.filter((k) => k.isNew && k.shift === 0).length;

  return (
    <details className="group border-b border-line px-4 py-3 sm:px-5" open={split || fresh > 0}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
        <Users className="size-4 text-primary" /> {tr('Уроки учеников')}
        {split && (
          <span className="font-normal text-fg-muted">
            ·{' '}
            {[...tracks]
              .sort((a, b) => a[0] - b[0])
              .map(([n, c]) => tr('урок {0}: {1} уч.', n, c))
              .join(' · ')}
          </span>
        )}
        {fresh > 0 && (
          <Badge tone="warning" size="sm">
            <Sparkles /> {tr('новеньких: {0}', fresh)}
          </Badge>
        )}
        <ChevronDown className="ml-auto size-4 text-fg-subtle transition-transform group-open:rotate-180" />
      </summary>
      <p className="mt-2 text-xs text-fg-muted">
        {tr('Новенький может начать с первого урока, пока группа идёт дальше. Выбор сохранится и на следующие занятия.')}
      </p>
      <ul className="mt-3 grid gap-2">
        {kids.map((k) => {
          const busy = pick.isPending && pick.variables?.studentId === k.studentId;
          return (
            <li key={k.studentId} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-[1_1_160px] truncate text-sm font-medium">
                {k.fullName}
                {k.isNew && (
                  <Badge tone="warning" size="sm" className="ml-2 align-middle">
                    {tr('новенький')}
                  </Badge>
                )}
              </span>
              <select
                aria-label={tr('Урок для {0}', k.fullName)}
                disabled={busy}
                value={k.shift === 0 ? '' : String(k.number ?? '')}
                onChange={(e) => pick.mutate({ studentId: k.studentId, number: e.target.value ? Number(e.target.value) : null })}
                className={cn(
                  'h-9 max-w-full flex-[1_1_220px] rounded-xl border border-line bg-surface px-2 text-sm outline-none focus:border-brand-500',
                  k.shift !== 0 && 'border-warning font-semibold',
                  busy && 'opacity-60',
                )}
              >
                <option value="">{tr('С группой · урок {0}', d.current ?? '—')}</option>
                {d.lessons.map((l) => (
                  <option key={l.number} value={l.number}>
                    {l.number}. {l.topic}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function OutlineDialog({
  lessonId,
  number,
  isToday,
  heldAt,
  canPick,
  picking,
  onPick,
  onClose,
}: {
  lessonId: string;
  number: number;
  isToday: boolean;
  heldAt: string | null;
  canPick: boolean;
  picking: boolean;
  onPick: () => void;
  onClose: () => void;
}) {
  const q = useQuery({ queryKey: ['lesson-program', lessonId, number], queryFn: () => api<Outline>(`/lessons/${lessonId}/program/${number}`) });
  const o = q.data;
  let t = 0;
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        size="lg"
        title={o ? `${o.number}. ${o.topic}` : tr('Урок {0}', number)}
        description={
          heldAt
            ? tr('Группа уже проходила этот урок {0}', new Date(heldAt).toLocaleDateString())
            : isToday
              ? tr('Этот урок стоит на сегодня')
              : tr('Посмотрите план и решите, проводить ли его сегодня')
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Закрыть')}
            </Button>
            {canPick && !isToday && (
              <Button loading={picking} onClick={onPick}>
                <CalendarCheck2 /> {tr('Провести сегодня этот урок')}
              </Button>
            )}
          </>
        }
      >
        {q.isLoading && <Skeleton className="h-40 rounded-xl" />}
        {o && (
          <div className="grid gap-4 text-sm">
            {o.goals && <p className="max-h-48 overflow-y-auto whitespace-pre-line leading-relaxed text-fg-muted">{o.goals}</p>}
            {o.plan.length > 0 && (
              <ol className="grid gap-1.5">
                {o.plan.map((s, i) => {
                  const from = t;
                  t += s.minutes;
                  return (
                    <li key={i} className="flex items-baseline gap-3">
                      <span className="tabular w-16 shrink-0 text-xs font-semibold text-fg-subtle">
                        {from}–{t} {tr('мин')}
                      </span>
                      <span className="font-medium">{s.title}</span>
                    </li>
                  );
                })}
              </ol>
            )}
            {o.hasQuiz && (
              <p className="flex items-center gap-2 text-fg-muted">
                <Gamepad2 className="size-4" /> {tr('В уроке есть квиз')}
              </p>
            )}
            {!isToday && canPick && (
              <p className="rounded-xl bg-surface-2 p-3 text-fg-muted">
                {tr('Если выбрать этот урок, сегодняшнее занятие станет уроком {0}, а следующие пойдут дальше по порядку. Вернуть расписание можно одной кнопкой.', number)}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
