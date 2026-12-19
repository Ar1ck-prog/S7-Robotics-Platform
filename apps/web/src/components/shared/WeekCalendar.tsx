import { addDays, addWeeks, format, isSameDay, isToday, startOfWeek } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/data';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import type { LessonView } from '@/lib/domain';
import { time, dfLocale } from '@/lib/format';
import { useLessons } from '@/lib/queries';
import { Trials } from '@/pages/mentor/Trials';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

export interface WeekFilters {
  mentorId?: string;
  branchId?: string;
  groupId?: string;
  studentId?: string;
}

/** Week calendar: seven columns on desktop, a day-by-day list on phones. */
export function WeekCalendar({
  filters = {},
  renderActions,
  onLessonClick,
  toolbar,
  showTrials,
}: {
  showTrials?:boolean;
  filters?: WeekFilters;
  renderActions?: (l: LessonView) => React.ReactNode;
  onLessonClick?: (l: LessonView) => void;
  toolbar?: React.ReactNode;
}) {
  const [week, setWeek] = React.useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const q = useLessons({ from: format(week, 'yyyy-MM-dd'), to: format(addDays(week, 6), 'yyyy-MM-dd'), ...filters });
  const byDay = (d: Date) => (q.data ?? []).filter((l) => isSameDay(new Date(l.startsAt), d)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const thisWeek = isSameDay(week, startOfWeek(new Date(), { weekStartsOn: 1 }));

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon-sm" aria-label={tr('Предыдущая неделя')} onClick={() => setWeek((w) => addWeeks(w, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="secondary" size="icon-sm" aria-label={tr('Следующая неделя')} onClick={() => setWeek((w) => addWeeks(w, 1))}>
            <ChevronRight />
          </Button>
          <div className="ml-2 text-base font-bold">
            {format(week, 'd MMM', { locale: dfLocale() })} — {format(addDays(week, 6), 'd MMM yyyy', { locale: dfLocale() })}
          </div>
          {!thisWeek && (
            <Button variant="ghost" size="sm" className="ml-1" onClick={() => setWeek(startOfWeek(new Date(), { weekStartsOn: 1 }))}>
              {tr('Сегодня')}
            </Button>
          )}
        </div>
        {toolbar && <div className="flex flex-wrap gap-2 lg:ml-auto">{toolbar}</div>}
      </div>

      {showTrials&&<Trials from={format(week,'yyyy-MM-dd')} to={format(addDays(week,6),'yyyy-MM-dd')}/>}
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          {/* desktop grid */}
          <div className="hidden gap-2 lg:grid lg:grid-cols-7">
            {days.map((d) => {
              const items = byDay(d);
              return (
                <div
                  key={d.toISOString()}
                  className={cn('min-h-64 rounded-2xl border p-2', isToday(d) ? 'border-brand-500/40 bg-primary-soft/40' : 'border-line bg-surface')}
                >
                  <div className="mb-2 flex items-baseline justify-between px-1">
                    <span className="text-xs font-semibold uppercase text-fg-subtle">{format(d, 'EEEEEE', { locale: dfLocale() })}</span>
                    <span className={cn('tabular text-sm font-bold', isToday(d) && 'grid size-7 place-items-center rounded-full bg-primary text-primary-fg')}>
                      {format(d, 'd')}
                    </span>
                  </div>
                  <div className="grid gap-1.5">
                    {q.isLoading
                      ? Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)
                      : items.map((l) => <LessonChip key={l.id} lesson={l} onClick={onLessonClick} actions={renderActions?.(l)} />)}
                  </div>
                </div>
              );
            })}
          </div>
          {/* mobile list */}
          <div className="grid gap-4 lg:hidden">
            {q.isLoading ? (
              <Skeleton className="h-40 rounded-2xl" />
            ) : !q.data?.length ? (
              <Card>
                <EmptyState compact icon={<CalendarDays />} title={showTrials?'Нет групповых занятий на этой неделе':tr('На этой неделе занятий нет')} />
              </Card>
            ) : (
              days
                .filter((d) => byDay(d).length)
                .map((d) => (
                  <section key={d.toISOString()}>
                    <h3 className={cn('mb-2 text-sm font-bold capitalize', isToday(d) && 'text-primary')}>
                      {isToday(d) ? tr('Сегодня, ') : ''}
                      {format(d, 'EEEE, d MMMM', { locale: dfLocale() })}
                    </h3>
                    <div className="grid gap-2">
                      {byDay(d).map((l) => (
                        <LessonChip key={l.id} lesson={l} onClick={onLessonClick} actions={renderActions?.(l)} large />
                      ))}
                    </div>
                  </section>
                ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

function LessonChip({
  lesson: l,
  onClick,
  actions,
  large,
}: {
  lesson: LessonView;
  onClick?: (l: LessonView) => void;
  actions?: React.ReactNode;
  large?: boolean;
}) {
  const cancelled = l.status === 'cancelled';
  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-xl border border-line bg-surface text-left shadow-xs transition-shadow hover:shadow-card',
        large ? 'p-3.5 pl-4' : 'p-2 pl-3',
        cancelled && 'opacity-55',
        onClick && 'cursor-pointer',
      )}
      onClick={() => onClick?.(l)}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => onClick && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick(l))}
    >
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: l.courseColor }} aria-hidden />
      <div className={cn('tabular whitespace-nowrap font-bold', large ? 'text-sm' : 'pr-6 text-[11px] xl:text-xs', cancelled && 'line-through')}>
        {time(l.startsAt)}–{time(l.endsAt)}
      </div>
      <div className={cn('font-semibold leading-snug', large ? 'truncate pr-10 text-[15px]' : 'line-clamp-2 break-words text-[12px] xl:text-[13px]')}>
        {l.groupName}
      </div>
      <div className={cn('truncate text-fg-subtle', large ? 'text-[13px]' : 'text-[11px]')}>
        {l.mentorName ?? tr('без ментора')}
        {l.programNumber ? ` · №${l.programNumber}` : ''}
        {large && l.room ? tr(' · каб. {0}', l.room) : ''}
      </div>
      {(l.isSubstitution || cancelled || l.originalStartsAt) && (
        <div className="mt-1 flex flex-wrap gap-1">
          {l.isSubstitution && (
            <Badge size="sm" tone="warning">
              {tr('замена')}
            </Badge>
          )}
          {cancelled && (
            <Badge size="sm" tone="danger">
              {tr('отменено')}
            </Badge>
          )}
          {l.originalStartsAt && !cancelled && (
            <Badge size="sm" tone="outline">
              {tr('перенос')}
            </Badge>
          )}
        </div>
      )}
      {actions && (
        <div
          className={cn(
            'absolute',
            large ? 'right-2 top-1/2 -translate-y-1/2' : 'right-0.5 top-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100',
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      )}
    </div>
  );
}
