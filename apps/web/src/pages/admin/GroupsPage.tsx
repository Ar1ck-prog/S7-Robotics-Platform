import { CalendarDays, Clock, Layers, MapPin, Plus, UserRound } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { GroupFormDialog } from '@/components/shared/GroupForm';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Segmented } from '@/components/ui/data';
import { NativeSelect, SearchInput } from '@/components/ui/form';
import { Badge, Card, Progress, Skeleton } from '@/components/ui/surface';
import { GROUP_STATUS, scheduleLabel, type GroupStatus } from '@/lib/domain';
import { relativeDay, time } from '@/lib/format';
import { useBranchId } from '@/lib/branch';
import { useCourses, useGroups } from '@/lib/queries';
import { tr } from '@/lib/i18n';

export default function GroupsPage() {
  const [status, setStatus] = React.useState<GroupStatus | 'current'>('current');
  const [courseId, setCourseId] = React.useState('');
  const [q, setQ] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const courses = useCourses();
  const branchId = useBranchId(); // from the top bar
  const groups = useGroups({ status: status === 'current' ? undefined : status, courseId: courseId || undefined, branchId: branchId || undefined });

  const items = (groups.data?.items ?? [])
    .filter((g) => (status === 'current' ? g.status !== 'archived' : true))
    .filter((g) => !q || `${g.name} ${g.mentor?.fullName ?? ''} ${g.course.name}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader
        title={tr('Группы')}
        description={groups.data ? `${items.length} ${items.length === 1 ? tr('группа') : tr('групп')}` : tr('Курсы, расписание, менторы')}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> {tr('Новая группа')}
          </Button>
        }
      />
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput className="lg:max-w-xs" placeholder={tr('Группа, курс или ментор')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Segmented
          size="sm"
          value={status}
          onChange={setStatus}
          className="scrollbar-none overflow-x-auto"
          options={[
            { value: 'current', label: tr('Текущие') },
            { value: 'recruiting', label: tr('Набор') },
            { value: 'active', label: tr('Идут') },
            { value: 'paused', label: tr('Пауза') },
            { value: 'archived', label: tr('Архив') },
          ]}
        />
        <NativeSelect aria-label={tr('Курс')} className="lg:ml-auto lg:w-56" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
          <option value="">{tr('Все курсы')}</option>
          {courses.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </div>

      {groups.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-52 rounded-2xl" />
          ))}
        </div>
      ) : groups.isError ? (
        <ErrorState error={groups.error} onRetry={() => groups.refetch()} />
      ) : !items.length ? (
        <Card>
          <EmptyState
            icon={<Layers />}
            title={q || courseId || status !== 'current' ? tr('Ничего не нашли') : tr('Групп пока нет')}
            description={tr('Создайте группу: курс, ментор и расписание на неделю — календарь занятий построится сам.')}
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> {tr('Новая группа')}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((g) => {
            const count = g.studentsCount ?? 0;
            const fill = Math.min(100, Math.round((count / g.capacity) * 100));
            return (
              <Link key={g.id} to={`/admin/groups/${g.id}`} className="group block rounded-2xl focus-visible:outline-none">
                <Card className="relative h-full overflow-hidden p-5 transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-pop group-focus-visible:ring-2 group-focus-visible:ring-brand-500">
                  <span className="absolute inset-x-0 top-0 h-1" style={{ background: g.course.color }} aria-hidden />
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: g.course.color }}>
                        {g.course.name}
                      </div>
                      <h3 className="mt-1 truncate text-base font-bold">{g.name}</h3>
                    </div>
                    <Badge size="sm" tone={GROUP_STATUS[g.status].tone}>
                      {GROUP_STATUS[g.status].label}
                    </Badge>
                  </div>
                  <dl className="mt-4 grid gap-2 text-[13px] text-fg-muted">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="size-4 text-fg-subtle" />
                      {scheduleLabel(g.schedule) || tr('расписание не задано')}
                    </div>
                    <div className="flex items-center gap-2">
                      <UserRound className="size-4 text-fg-subtle" />
                      {g.mentor?.fullName ?? <span className="text-warning">{tr('ментор не назначен')}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="size-4 text-fg-subtle" />
                      {g.branch.name}
                      {g.room && tr(' · каб. {0}', g.room)}
                    </div>
                    {g.nextLessonAt && (
                      <div className="flex items-center gap-2">
                        <Clock className="size-4 text-fg-subtle" />
                        {tr('Следующее:')} {relativeDay(g.nextLessonAt)}, {time(g.nextLessonAt)}
                      </div>
                    )}
                  </dl>
                  <div className="mt-4">
                    <div className="mb-1.5 flex justify-between text-xs font-semibold">
                      <span className="text-fg-subtle">{tr('Заполненность')}</span>
                      <span className="tabular">
                        {count}/{g.capacity}
                      </span>
                    </div>
                    <Progress value={fill} tone={fill >= 100 ? 'warning' : 'brand'} />
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      <GroupFormDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
