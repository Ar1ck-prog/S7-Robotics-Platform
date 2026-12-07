import { CalendarDays, Clock, Layers, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { ReportProblemButton } from '@/components/inventory/ReportProblemButton';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/data';
import { Card, Skeleton } from '@/components/ui/surface';
import { scheduleLabel } from '@/lib/domain';
import { plural, relativeDay, time } from '@/lib/format';
import { useGroups } from '@/lib/queries';
import { tr } from '@/lib/i18n';

export default function MyGroupsPage() {
  const groups = useGroups();
  const items = (groups.data?.items ?? []).filter((g) => g.status !== 'archived');
  return (
    <>
      <PageHeader
        title={tr('Мои группы')}
        description={groups.data ? `${items.length} ${plural(items.length, ['группа', 'группы', 'групп'])}` : undefined}
        actions={<ReportProblemButton />}
      />
      {groups.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      ) : groups.isError ? (
        <ErrorState error={groups.error} onRetry={() => groups.refetch()} />
      ) : !items.length ? (
        <Card>
          <EmptyState
            icon={<Layers />}
            title={tr('Групп пока нет')}
            description={tr('Когда администратор назначит вас ментором группы, она появится здесь.')}
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((g) => (
            <Card key={g.id} className="relative overflow-hidden p-5">
              <span className="absolute inset-x-0 top-0 h-1" style={{ background: g.course.color }} aria-hidden />
              <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: g.course.color }}>
                {g.course.name}
              </div>
              <h3 className="mt-1 text-base font-bold">{g.name}</h3>
              <div className="mt-3 grid gap-1.5 text-[13px] text-fg-muted">
                <div className="flex items-center gap-2">
                  <CalendarDays className="size-4 text-fg-subtle" /> {scheduleLabel(g.schedule)}
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="size-4 text-fg-subtle" /> {g.branch.name}
                  {g.room && tr(' · каб. {0}', g.room)}
                </div>
                {g.nextLessonAt && (
                  <div className="flex items-center gap-2">
                    <Clock className="size-4 text-fg-subtle" /> {relativeDay(g.nextLessonAt)}, {time(g.nextLessonAt)}
                  </div>
                )}
              </div>
              <div className="mt-3 text-sm font-semibold">
                {g.studentsCount ?? 0} {plural(g.studentsCount ?? 0, ['ученик', 'ученика', 'учеников'])}
              </div>
              <Link to="/mentor/schedule" className="absolute inset-0" aria-label={tr('Расписание группы {0}', g.name)} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
