import { CalendarClock } from 'lucide-react';
import * as React from 'react';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/data';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/surface';
import { LESSON_STATUS } from '@/lib/domain';
import { date, time } from '@/lib/format';
import { useLessons } from '@/lib/queries';
import { tr } from '@/lib/i18n';

function isoDay(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' });
}

/** Lessons of a child: the last 90 days and the next two weeks. Attendance marks join this list in stage 5. */
export function StudentActivity({ studentId }: { studentId: string }) {
  const range = React.useMemo(() => ({ from: isoDay(-90), to: isoDay(14), studentId }), [studentId]);
  const q = useLessons(range);
  if (q.isLoading) return <ListSkeleton rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const lessons = [...(q.data ?? [])].sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  if (!lessons.length)
    return (
      <EmptyState
        icon={<CalendarClock />}
        title={tr('Занятий пока нет')}
        description={tr('Когда у группы появится расписание, занятия ребёнка будут здесь.')}
      />
    );
  const now = Date.now();
  return (
    <Card>
      <CardHeader title={tr('Занятия')} description={tr('Последние 3 месяца и ближайшие 2 недели')} />
      <CardBody>
        <ol className="grid gap-2">
          {lessons.map((l) => {
            const upcoming = new Date(l.startsAt).getTime() > now;
            return (
              <li key={l.id} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-3">
                <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: l.courseColor }} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">
                    {l.groupName}
                    {l.programNumber && (
                      <span className="font-normal text-fg-subtle">
                        {' '}
                        {tr('· урок №')}
                        {l.programNumber}
                      </span>
                    )}
                  </div>
                  <div className="text-[13px] text-fg-subtle">
                    {date(l.startsAt, 'EEEEEE, d MMM')} · {time(l.startsAt)} · {l.mentorName ?? tr('ментор не назначен')}
                  </div>
                </div>
                <Badge size="sm" tone={upcoming && l.status === 'planned' ? 'neutral' : LESSON_STATUS[l.status].tone}>
                  {upcoming && l.status === 'planned' ? tr('Скоро') : LESSON_STATUS[l.status].label}
                </Badge>
              </li>
            );
          })}
        </ol>
      </CardBody>
    </Card>
  );
}
