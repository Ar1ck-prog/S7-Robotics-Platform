import { TuitionForecast, type Forecast } from './TuitionForecast';
import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  ArrowRight,
  CircleDollarSign,
  ClipboardList,
  FileWarning,
  Gauge,
  GraduationCap,
  Layers,
  UserCheck,
  Users,
} from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { MonthPicker } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { ErrorState, PageHeader, StatTile } from '@/components/ui/data';
import { NativeSelect } from '@/components/ui/form';
import { Card, Progress, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { useBranchId } from '@/lib/branch';
import { currentPeriod, monthLabel } from '@/lib/finance';
import { date, shortDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

interface Dashboard {
  forecast?: Forecast;
  period: string;
  people: { students: number; groups: number; mentors: number; newStudents: number; leftStudents: number };
  attendancePct: number | null;
  leads: { created: number; won: number; lost: number; open: number; conversionPct: number | null };
  directions: { direction: string; students: number }[];
  groups: {
    id: string;
    name: string;
    mentorName: string | null;
    capacity: number;
    students: number;
    fillPct: number;
    revenue: number;
    revenuePerStudent: number;
    payShare: number;
    expenseShare: number;
    profit: number;
  }[];
  attention: {
    debtors: { parentId: string; parentName: string; phone: string; children: string; debt: number; since: string }[];
    dueSoon: { id: string; studentName: string; parentName: string; left: number; dueDate: string }[];
    absences: { studentId: string; studentName: string; groupName: string; lastLesson: string }[];
    expiring: { id: string; number: string; endDate: string; studentName: string }[];
    tasks: { id: string; title: string; dueAt: string; assigneeName: string }[];
  };
}
interface Filters {
  branches: { id: string; name: string }[];
  directions: string[];
  groups: { id: string; name: string }[];
  mentors: { id: string; name: string }[];
}

export default function DashboardPage() {
  const [period, setPeriod] = React.useState(currentPeriod());
  // the branch comes from the switcher in the top bar
  const branchId = useBranchId();
  const [local, setSlice] = React.useState({ direction: '', groupId: '', mentorId: '' });
  const slice = React.useMemo(() => ({ ...local, branchId }), [local, branchId]);
  const filters = useQuery({ queryKey: ['dashboard', 'filters'], queryFn: () => api<Filters>('/dashboard/filters'), staleTime: 300_000 });
  const q = useQuery({
    queryKey: ['dashboard', period, slice],
    queryFn: () => api<Dashboard>('/dashboard', { query: { period, ...slice } }),

  });
  const d = q.data;
  const set = (k: keyof typeof local, v: string) => setSlice((s) => ({ ...s, [k]: v }));

  return (
    <>
      <PageHeader
        title={tr('Дашборд')}
        description={tr('Центр за {0}: люди, деньги и то, что требует внимания.', monthLabel(period, false).toLowerCase())}
        actions={<MonthPicker value={period} onChange={setPeriod} max={currentPeriod()} />}
      />

      {/* slices: one row above the charts */}
      <div className="mb-5 grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
        <NativeSelect value={slice.direction} onChange={(e) => set('direction', e.target.value)} className="md:w-44" aria-label={tr('Направление')}>
          <option value="">{tr('Все направления')}</option>
          {filters.data?.directions.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </NativeSelect>
        <NativeSelect value={slice.groupId} onChange={(e) => set('groupId', e.target.value)} className="md:w-56" aria-label={tr('Группа')}>
          <option value="">{tr('Все группы')}</option>
          {filters.data?.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect value={slice.mentorId} onChange={(e) => set('mentorId', e.target.value)} className="md:w-48" aria-label={tr('Ментор')}>
          <option value="">{tr('Все менторы')}</option>
          {filters.data?.mentors.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
        {Object.values(local).some(Boolean) && (
          <Button variant="ghost" size="sm" onClick={() => setSlice({ direction: '', groupId: '', mentorId: '' })}>
            {tr('Сбросить')}
          </Button>
        )}
      </div>

      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d ? (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[108px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      ) : (
        <div className={cn('grid gap-6 transition-opacity', q.isFetching && 'opacity-70')}>
          {d.forecast && <TuitionForecast data={d.forecast} />}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label={tr('Ученики')}
              value={d.people.students}
              icon={<GraduationCap />}
              tone="neutral"
              hint={tr('+{0} новых · −{1} ушли', d.people.newStudents, d.people.leftStudents)}
            />
            <StatTile
              label={tr('Группы и менторы')}
              value={`${d.people.groups} · ${d.people.mentors}`}
              icon={<Layers />}
              tone="neutral"
              hint={tr('активные группы · менторы')}
            />
            <StatTile
              label={tr('Посещаемость')}
              value={d.attendancePct === null ? '—' : `${d.attendancePct}%`}
              icon={<UserCheck />}
              tone={d.attendancePct !== null && d.attendancePct < 75 ? 'warning' : 'success'}
              hint={tr('был или опоздал')}
            />
            <StatTile
              label={tr('Заявки')}
              value={d.leads.created}
              icon={<ClipboardList />}
              tone="neutral"
              hint={tr('{0} в работе · конверсия {1}', d.leads.open, d.leads.conversionPct === null ? '—' : `${d.leads.conversionPct}%`)}
            />
          </div>

            <DirectionsCard rows={d.directions} />
          <GroupsCard groups={d.groups} />
          <Attention a={d.attention} />
        </div>
      )}
    </>
  );
}

function DirectionsCard({ rows }: { rows: Dashboard['directions'] }) {
  const max = Math.max(1, ...rows.map((r) => r.students));
  const total = rows.reduce((s, r) => s + r.students, 0);
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-[15px] font-bold text-fg">{tr('Ученики по направлениям')}</h2>
      <p className="mb-4 text-xs text-fg-subtle">
        {tr('Всего')} {total}
      </p>
      <ul className="grid gap-4">
        {rows.map((r) => (
          <li key={r.direction} className="group">
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-fg">{r.direction}</span>
              <span className="tabular text-fg-muted">
                <b className="text-fg">{r.students}</b> · {total ? Math.round((r.students / total) * 100) : 0}%
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-surface-2" title={`${r.direction}: ${r.students}`}>
              <div className="h-full rounded-r-[4px] bg-[var(--viz-1)] transition-[width] duration-500" style={{ width: `${(r.students / max) * 100}%` }} />
            </div>
          </li>
        ))}
        {rows.length === 0 && <li className="text-sm text-fg-subtle">{tr('Нет данных')}</li>}
      </ul>
    </Card>
  );
}

function GroupsCard({ groups }: { groups: Dashboard['groups'] }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-2 px-5 pb-3 pt-5">
        <div>
          <h2 className="text-[15px] font-bold text-fg">{tr('Заполняемость групп')}</h2>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/admin/groups">
            {tr('Все группы')} <ArrowRight />
          </Link>
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-line bg-surface-2/60 text-left text-xs font-semibold uppercase tracking-wide text-fg-subtle">
              <th className="px-5 py-2.5">{tr('Группа')}</th>
              <th className="w-44 px-4 py-2.5">{tr('Заполнено')}</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {groups.map((g) => (
              <tr key={g.id} className="border-b border-line last:border-0">
                <td className="px-5 py-3">
                  <Link to={`/admin/groups/${g.id}`} className="font-semibold text-fg hover:text-primary">
                    {g.name}
                  </Link>
                  <div className="text-xs text-fg-subtle">{g.mentorName ?? tr('без ментора')}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-fg-muted">
                      {g.students} {tr('из')} {g.capacity}
                    </span>
                    <span className="font-semibold text-fg">{g.fillPct}%</span>
                  </div>
                  <Progress value={g.fillPct} tone={g.fillPct >= 90 ? 'success' : g.fillPct < 50 ? 'warning' : 'brand'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------------- attention lists ---------------- */

function AttentionCard({
  icon,
  title,
  count,
  tone,
  to,
  children,
  empty,
}: {
  icon: React.ReactNode;
  title: string;
  count: number;
  tone: 'danger' | 'warning' | 'brand';
  to?: string;
  children: React.ReactNode;
  empty: string;
}) {
  const toneCls = { danger: 'bg-danger-soft text-danger', warning: 'bg-warning-soft text-warning', brand: 'bg-primary-soft text-primary-soft-fg' }[tone];
  return (
    <Card className="flex flex-col p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className={cn('grid size-8 place-items-center rounded-lg [&_svg]:size-4', toneCls)}>{icon}</span>
        <h3 className="flex-1 text-sm font-bold text-fg">{title}</h3>
        <span className={cn('tabular rounded-full px-2 py-0.5 text-xs font-bold', count ? toneCls : 'bg-surface-2 text-fg-subtle')}>{count}</span>
      </div>
      {count === 0 ? <p className="py-3 text-sm text-fg-subtle">{empty}</p> : <ul className="grid gap-0.5">{children}</ul>}
      {to && count > 0 && (
        <Link to={to} className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-semibold text-primary hover:underline">
          {tr('Открыть')} <ArrowRight className="size-3" />
        </Link>
      )}
    </Card>
  );
}

function Row({ to, title, sub, right }: { to: string; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <li>
      <Link to={to} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2/70">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-fg">{title}</div>
          {sub && <div className="truncate text-xs text-fg-subtle">{sub}</div>}
        </div>
        {right && <div className="tabular shrink-0 text-sm font-bold text-fg">{right}</div>}
      </Link>
    </li>
  );
}

function Attention({ a }: { a: Dashboard['attention'] }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-[15px] font-bold text-fg">
        <Gauge className="size-4 text-primary" /> {tr('Требует внимания')}
      </h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <AttentionCard icon={<Users />} title={tr('Пропускают подряд')} count={a.absences.length} tone="warning" empty={tr('Все ходят — отлично')}>
          {a.absences.map((x) => (
            <Row
              key={x.studentId}
              to={`/admin/students/${x.studentId}`}
              title={x.studentName}
              sub={tr('{0} · последнее {1}', x.groupName, shortDate(x.lastLesson))}
            />
          ))}
        </AttentionCard>
        <AttentionCard
          icon={<FileWarning />}
          title={tr('Заканчиваются договоры')}
          count={a.expiring.length}
          tone="brand"
          to="/admin/contracts"
          empty={tr('В ближайшие недели — нет')}
        >
          {a.expiring.map((x) => (
            <Row key={x.id} to={`/admin/contracts?contract=${x.id}`} title={x.studentName} sub={`№ ${x.number}`} right={date(x.endDate, 'd MMM')} />
          ))}
        </AttentionCard>
        <AttentionCard
          icon={<AlarmClock />}
          title={tr('Просроченные задачи')}
          count={a.tasks.length}
          tone="danger"
          to="/admin/tasks"
          empty={tr('Менторы всё успевают')}
        >
          {a.tasks.map((x) => (
            <Row key={x.id} to={`/admin/tasks?task=${x.id}`} title={x.title} sub={tr('{0} · срок {1}', x.assigneeName, shortDate(x.dueAt))} />
          ))}
        </AttentionCard>
        <Card className="flex flex-col justify-between gap-4 bg-gradient-to-br from-primary-soft/70 to-surface p-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
              <CircleDollarSign className="size-4 text-primary" /> {tr('Отчёты и выгрузки')}
            </h3>
            <p className="mt-1 text-sm text-fg-muted">{tr('Начисления, оплаты, должники, посещаемость и зарплаты — в Excel или CSV.')}</p>
          </div>
          <Button asChild variant="secondary" size="sm" className="self-start">
            <Link to="/admin/reports">
              {tr('Перейти к отчётам')} <ArrowRight />
            </Link>
          </Button>
        </Card>
      </div>
    </section>
  );
}
