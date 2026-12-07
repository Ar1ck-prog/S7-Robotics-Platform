import { Baby, CalendarCheck2, GraduationCap, MessageSquareQuote, Sparkles } from 'lucide-react';
import { ChildSwitcher } from '@/components/parent/ChildHeader';
import { EmptyState, ErrorState, PageHeader, StatTile } from '@/components/ui/data';
import { Tooltip } from '@/components/ui/overlay';
import { Card, CardHeader, Skeleton } from '@/components/ui/surface';
import { date, plural, shortDate } from '@/lib/format';
import { type ProgramLessonState, type Progress, useActiveChild, useProgress } from '@/lib/parent';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const STATE: Record<ProgramLessonState, { label: string; cls: string }> = {
  done: { label: tr('Пройден'), cls: 'bg-primary text-primary-fg' },
  missed: { label: tr('Пропущен'), cls: 'bg-warning-soft text-warning ring-1 ring-inset ring-warning/40' },
  unmarked: { label: tr('Прошёл, без отметки'), cls: 'bg-surface-2 text-fg-muted' },
  planned: { label: tr('Запланирован'), cls: 'border border-dashed border-line-strong text-fg-muted' },
  later: { label: tr('Впереди'), cls: 'border border-line text-fg-subtle' },
};

/** Progress (spec 5.3): mastered skills, the program map and attendance by month. */
export default function ProgressPage() {
  const { query, children, child, select } = useActiveChild();
  const progress = useProgress(child?.id);

  if (query.isLoading) return <Skeleton className="mx-auto h-96 max-w-3xl rounded-2xl" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!child)
    return (
      <Card className="mx-auto max-w-2xl">
        <EmptyState
          icon={<Baby />}
          title={tr('Пока нечего показать')}
          description={tr('Прогресс появится, когда ребёнка запишут в группу и пройдут первые занятия.')}
        />
      </Card>
    );

  return (
    <div className="mx-auto max-w-3xl">
      <ChildSwitcher items={children} activeId={child.id} onSelect={select} />
      <PageHeader title={tr('Прогресс: {0}', child.fullName.split(' ')[0])} description={tr('Чему научился ребёнок и сколько программы уже пройдено.')} />
      {progress.isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : progress.isError || !progress.data ? (
        <ErrorState error={progress.error} onRetry={() => progress.refetch()} />
      ) : (
        <ProgressBody p={progress.data} />
      )}
    </div>
  );
}

export function ProgressBody({ p }: { p: Progress }) {
  const s = p.summary;
  const maxTimes = Math.max(1, ...p.skills.map((x) => x.times));
  return (
    <div className="grid gap-4 animate-rise">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile
          label={tr('Посещаемость')}
          value={s.attendancePct === null ? '—' : `${s.attendancePct}%`}
          icon={<CalendarCheck2 />}
          hint={tr('за полгода')}
          tone="success"
        />
        <StatTile label={tr('Занятий')} value={s.lessonsAttended} icon={<GraduationCap />} hint={tr('посещено')} />
        <StatTile label={tr('Навыков')} value={s.skills} icon={<Sparkles />} hint={tr('освоено')} tone="warning" />
        <StatTile label={tr('Отзывов')} value={s.notes} icon={<MessageSquareQuote />} hint={tr('лично о ребёнке')} tone="neutral" />
      </div>

      {p.programs.map((g) => {
        const done = g.lessons.filter((l) => l.state === 'done').length;
        const pct = g.lessons.length ? Math.round((done / g.lessons.length) * 100) : 0;
        return (
          <Card key={g.groupId}>
            <CardHeader
              title={g.programName ?? g.groupName}
              description={
                g.programName
                  ? tr('{0} · пройдено {1} из {2} {3}', g.groupName, done, g.lessons.length, plural(g.lessons.length, ['урока', 'уроков', 'уроков']))
                  : tr('Программа ещё не назначена')
              }
              action={g.lessons.length > 0 && <span className="tabular text-2xl font-extrabold text-primary">{pct}%</span>}
            />
            {g.lessons.length > 0 && (
              <div className="p-5 pt-4">
                <div className="mb-4 h-2 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: g.courseColor }} />
                </div>
                <ol className="grid grid-cols-8 gap-1.5 sm:grid-cols-12 sm:gap-2" aria-label={tr('Карта программы')}>
                  {g.lessons.map((l) => (
                    <li key={l.number}>
                      <Tooltip
                        content={tr('Урок {0}: {1} — {2}{3}', l.number, l.topic, STATE[l.state].label.toLowerCase(), l.date ? `, ${shortDate(l.date)}` : '')}
                      >
                        <span
                          tabIndex={0}
                          className={cn(
                            'tabular grid aspect-square place-items-center rounded-lg text-xs font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            STATE[l.state].cls,
                          )}
                          aria-label={tr('Урок {0}: {1}, {2}', l.number, l.topic, STATE[l.state].label)}
                        >
                          {l.number}
                        </span>
                      </Tooltip>
                    </li>
                  ))}
                </ol>
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-fg-subtle">
                  {(['done', 'missed', 'planned', 'later'] as const).map((k) => (
                    <span key={k} className="inline-flex items-center gap-1.5">
                      <span className={cn('size-3 rounded', STATE[k].cls)} aria-hidden /> {STATE[k].label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>
        );
      })}

      <Card>
        <CardHeader icon={<Sparkles />} title={tr('Освоенные навыки')} description={tr('Чем чаще навык встречался на занятиях, тем крупнее он показан.')} />
        <div className="p-5 pt-4">
          {p.skills.length ? (
            <ul className="flex flex-wrap gap-2">
              {p.skills.map((sk) => {
                const w = sk.times / maxTimes;
                return (
                  <li key={sk.id}>
                    <Tooltip content={tr('{0} {1} · впервые {2}', sk.times, plural(sk.times, ['раз', 'раза', 'раз']), date(sk.firstAt, 'd MMMM'))}>
                      <span
                        tabIndex={0}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          w > 0.66
                            ? 'bg-primary px-4 py-2 text-[15px] text-primary-fg'
                            : w > 0.33
                              ? 'bg-primary-soft px-3.5 py-1.5 text-sm text-primary-soft-fg'
                              : 'bg-surface-2 px-3 py-1.5 text-[13px] text-fg-muted',
                        )}
                      >
                        {sk.name}
                        <span className="tabular opacity-70">×{sk.times}</span>
                      </span>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-fg-subtle">{tr('Навыки появятся после первых отчётов ментора.')}</p>
          )}
        </div>
      </Card>

      {p.months.length > 0 && <Months months={p.months} />}
    </div>
  );
}

function Months({ months }: { months: Progress['months'] }) {
  const max = Math.max(1, ...months.map((m) => m.present + m.late + m.absent + m.excused));
  const parts = [
    { key: 'present', label: tr('Был'), cls: 'bg-success' },
    { key: 'late', label: tr('Опоздал'), cls: 'bg-warning' },
    { key: 'excused', label: tr('Уважительная'), cls: 'bg-info' },
    { key: 'absent', label: tr('Пропуск'), cls: 'bg-danger' },
  ] as const;
  return (
    <Card>
      <CardHeader icon={<CalendarCheck2 />} title={tr('Посещаемость по месяцам')} />
      <div className="p-5 pt-4">
        <div className="flex h-40 items-end gap-3 sm:gap-5">
          {months.map((m) => {
            const total = m.present + m.late + m.absent + m.excused;
            return (
              <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className="tabular text-xs font-bold text-fg-muted">{total}</span>
                <div
                  className="flex w-full max-w-12 flex-col-reverse overflow-hidden rounded-lg"
                  style={{ height: `${(total / max) * 100}%` }}
                  role="img"
                  aria-label={tr('{0}: был {1}, пропустил {2}', date(`${m.month}-01`, 'LLLL'), m.present + m.late, m.absent + m.excused)}
                >
                  {parts.map((pt) => (m[pt.key] ? <div key={pt.key} className={pt.cls} style={{ flex: m[pt.key] }} /> : null))}
                </div>
                <span className="text-xs font-semibold capitalize text-fg-subtle">{date(`${m.month}-01`, 'LLL')}</span>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-fg-subtle">
          {parts.map((pt) => (
            <span key={pt.key} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2.5 rounded-full', pt.cls)} aria-hidden /> {pt.label}
            </span>
          ))}
        </div>
      </div>
    </Card>
  );
}
