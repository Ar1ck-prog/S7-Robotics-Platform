import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarClock,
  CircleDollarSign,
  ClipboardList,
  FileWarning,
  Gauge,
  GraduationCap,
  Layers,
  LineChart as LineIcon,
  Receipt,
  Table2,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AiBriefingCard } from '@/components/ai/AiBriefingCard';
import { MonthPicker } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { ErrorState, PageHeader, Segmented, StatTile } from '@/components/ui/data';
import { NativeSelect } from '@/components/ui/form';
import { Avatar, Card, Progress, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { useBranchId } from '@/lib/branch';
import { currentPeriod, monthLabel } from '@/lib/finance';
import { date, money, phone, shortDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { numberLocale, tr } from '@/lib/i18n';

interface Dashboard {
  period: string;
  people: { students: number; groups: number; mentors: number; newStudents: number; leftStudents: number };
  attendancePct: number | null;
  leads: { created: number; won: number; lost: number; open: number; conversionPct: number | null };
  /** shares of the net profit; null when sliced by branch/group or when no partners are set */
  partners: { name: string; userId: string | null; percent: number; amount: number }[] | null;
  money: {
    billed: number;
    paid: number;
    debt: number;
    overdue: number;
    invoices: number;
    avgCheck: number;
    received: number;
    payroll: number;
    expenses: number;
    profit: number;
  };
  trend: { period: string; billed: number; paid: number; payroll: number; expenses: number; profit: number }[];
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

/** 1 250 000 ₸ → "1,25 млн", 85 000 ₸ → "85 тыс" (axis ticks only; tooltips show exact sums) */
function compact(tiyn: number) {
  const t = tiyn / 100;
  if (Math.abs(t) >= 1_000_000) return tr('{0} млн', (t / 1_000_000).toLocaleString(numberLocale(), { maximumFractionDigits: 2 }));
  if (Math.abs(t) >= 1000) return tr('{0} тыс', Math.round(t / 1000).toLocaleString(numberLocale()));
  return t.toLocaleString(numberLocale());
}

const SERIES = [
  { key: 'billed', label: tr('Начислено'), color: 'var(--viz-1)' },
  { key: 'profit', label: tr('Прибыль'), color: 'var(--viz-2)' },
  { key: 'paid', label: tr('Оплачено'), color: 'var(--viz-3)' },
] as const;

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
    placeholderData: (prev) => prev,
  });
  const d = q.data;
  const sliced = Object.values(slice).some(Boolean);
  const set = (k: keyof typeof local, v: string) => setSlice((s) => ({ ...s, [k]: v }));

  return (
    <>
      <PageHeader
        title={tr('Дашборд')}
        description={tr('Центр за {0}: люди, деньги и то, что требует внимания.', monthLabel(period, false).toLowerCase())}
        actions={<MonthPicker value={period} onChange={setPeriod} max={currentPeriod()} />}
      />

      <AiBriefingCard />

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
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-[108px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      ) : (
        <div className={cn('grid gap-6 transition-opacity', q.isFetching && 'opacity-70')}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label={tr('Начислено')}
              value={money(d.money.billed)}
              icon={<Receipt />}
              hint={tr('{0} начислений · чек {1}', d.money.invoices, money(d.money.avgCheck))}
            />
            <StatTile
              label={tr('Оплачено')}
              value={money(d.money.paid)}
              icon={<Wallet />}
              tone="success"
              hint={d.money.billed ? tr('{0}% собрано', Math.round((d.money.paid / d.money.billed) * 100)) : undefined}
            />
            <StatTile
              label={tr('Долг')}
              value={money(d.money.debt)}
              icon={<Banknote />}
              tone={d.money.overdue ? 'danger' : 'warning'}
              hint={d.money.overdue ? tr('{0} просрочено', money(d.money.overdue)) : tr('без просрочек')}
            />
            <StatTile
              label={tr('Чистая прибыль')}
              value={money(d.money.profit)}
              icon={<TrendingUp />}
              tone={d.money.profit >= 0 ? 'brand' : 'danger'}
              hint={tr('зарплаты {0} · расходы {1}{2}', compact(d.money.payroll), compact(d.money.expenses), sliced ? tr(' (доля)') : '')}
            />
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

          <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
            <MoneyChart trend={d.trend} />
            <DirectionsCard rows={d.directions} />
          </div>

          {d.partners && <PartnersCard partners={d.partners} profit={d.money.profit} />}
          <GroupsCard groups={d.groups} />
          <Attention a={d.attention} />
        </div>
      )}
    </>
  );
}

/* ---------------- money by month ---------------- */

function MoneyChart({ trend }: { trend: Dashboard['trend'] }) {
  const [view, setView] = React.useState<'chart' | 'table'>('chart');
  const data = trend.map((t) => ({ ...t, label: monthLabel(t.period, false).slice(0, 3) }));
  const last = data[data.length - 1];
  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-bold text-fg">{tr('Деньги по месяцам')}</h2>
          <p className="text-xs text-fg-subtle">{tr('Прибыль = начислено − зарплаты − расходы')}</p>
        </div>
        <Segmented
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'chart', label: <LineIcon className="size-3.5" aria-label={tr('График')} /> },
            { value: 'table', label: <Table2 className="size-3.5" aria-label={tr('Таблица')} /> },
          ]}
        />
      </div>
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label={tr('Легенда')}>
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ background: s.color }} aria-hidden />
            {s.label}
            {last && <b className="tabular font-semibold text-fg">{compact(last[s.key])}</b>}
          </li>
        ))}
      </ul>
      {view === 'chart' ? (
        <div className="h-[260px] w-full sm:h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--s7-line)" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'var(--s7-fg-subtle)', fontSize: 12 }} dy={6} />
              <YAxis tickLine={false} axisLine={false} width={64} tick={{ fill: 'var(--s7-fg-subtle)', fontSize: 12 }} tickFormatter={compact} />
              <Tooltip cursor={{ stroke: 'var(--s7-line-strong)', strokeWidth: 1 }} content={<MoneyTooltip />} />
              {SERIES.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  dot={{ r: 3, strokeWidth: 2, fill: 'var(--s7-surface)' }}
                  activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--s7-surface)' }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-fg-subtle">
                <th className="py-2 pr-3 font-semibold">{tr('Месяц')}</th>
                <th className="py-2 pr-3 text-right font-semibold">{tr('Начислено')}</th>
                <th className="py-2 pr-3 text-right font-semibold">{tr('Оплачено')}</th>
                <th className="py-2 pr-3 text-right font-semibold">{tr('Зарплаты')}</th>
                <th className="py-2 pr-3 text-right font-semibold">{tr('Расходы')}</th>
                <th className="py-2 text-right font-semibold">{tr('Прибыль')}</th>
              </tr>
            </thead>
            <tbody className="tabular divide-y divide-line">
              {trend.map((t) => (
                <tr key={t.period}>
                  <td className="py-2 pr-3 font-semibold text-fg">{monthLabel(t.period)}</td>
                  <td className="py-2 pr-3 text-right">{money(t.billed)}</td>
                  <td className="py-2 pr-3 text-right">{money(t.paid)}</td>
                  <td className="py-2 pr-3 text-right">{money(t.payroll)}</td>
                  <td className="py-2 pr-3 text-right">{money(t.expenses)}</td>
                  <td className={cn('py-2 text-right font-bold', t.profit < 0 ? 'text-danger' : 'text-fg')}>{money(t.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function MoneyTooltip({ active, payload }: { active?: boolean; payload?: { payload: Dashboard['trend'][number] }[] }) {
  if (!active || !payload?.length) return null;
  const t = payload[0].payload;
  return (
    <div className="min-w-[200px] rounded-xl border border-line bg-elevated px-3 py-2.5 text-xs shadow-pop">
      <div className="mb-1.5 font-bold text-fg">{monthLabel(t.period)}</div>
      {SERIES.map((s) => (
        <div key={s.key} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-fg-muted">
            <span className="size-2 rounded-full" style={{ background: s.color }} aria-hidden />
            {s.label}
          </span>
          <span className="tabular font-semibold text-fg">{money(t[s.key])}</span>
        </div>
      ))}
      <div className="mt-1.5 border-t border-line pt-1.5 text-fg-subtle">
        {tr('зарплаты')} {money(t.payroll)} {tr('· расходы')} {money(t.expenses)}
      </div>
    </div>
  );
}

/* ---------------- students by direction ---------------- */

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

/* ---------------- partners: shares of the net profit ---------------- */

function PartnersCard({ partners, profit }: { partners: NonNullable<Dashboard['partners']>; profit: number }) {
  const total = partners.reduce((s, p) => s + p.percent, 0);
  return (
    <Card className="p-4 sm:p-5" data-testid="partners-card">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="text-[15px] font-bold text-fg">{tr('Доли партнёров')}</h2>
          <p className="text-xs text-fg-subtle">
            {profit > 0 ? tr('от чистой прибыли {0} за месяц', money(profit)) : tr('Прибыли за месяц нет — распределять нечего')}
            {total < 100 && tr(' · не распределено {0}%', 100 - total)}
          </p>
        </div>
        <Link to="/admin/settings#partners" className="text-xs font-semibold text-primary hover:underline">
          {tr('Изменить доли')}
        </Link>
      </div>
      <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {partners.map((p, i) => (
          <li key={`${p.name}-${i}`} className="flex items-center gap-3">
            <Avatar name={p.name} size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-semibold text-fg" title={p.name}>
                  {p.name}
                </span>
                <span className="tabular shrink-0 text-fg-muted">{p.percent}%</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                <div className="h-full rounded-r-[4px] bg-[var(--viz-2)]" style={{ width: `${p.percent}%` }} />
              </div>
              <div className="tabular mt-1 text-sm font-bold text-fg">{money(p.amount)}</div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------------- groups: fill & profitability ---------------- */

function GroupsCard({ groups }: { groups: Dashboard['groups'] }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-2 px-5 pb-3 pt-5">
        <div>
          <h2 className="text-[15px] font-bold text-fg">{tr('Группы: заполняемость и рентабельность')}</h2>
          <p className="text-xs text-fg-subtle">{tr('Рентабельность = начислено − доля зарплаты ментора (по занятиям) − доля расходов (по детям)')}</p>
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
              <th className="px-4 py-2.5 text-right">{tr('Начислено')}</th>
              <th className="hidden px-4 py-2.5 text-right md:table-cell">{tr('На ребёнка')}</th>
              <th className="hidden px-4 py-2.5 text-right lg:table-cell">{tr('Зарплата')}</th>
              <th className="hidden px-4 py-2.5 text-right lg:table-cell">{tr('Расходы')}</th>
              <th className="px-5 py-2.5 text-right">{tr('Прибыль')}</th>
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
                <td className="px-4 py-3 text-right font-semibold text-fg">{money(g.revenue)}</td>
                <td className="hidden px-4 py-3 text-right text-fg-muted md:table-cell">{money(g.revenuePerStudent)}</td>
                <td className="hidden px-4 py-3 text-right text-fg-muted lg:table-cell">{money(g.payShare)}</td>
                <td className="hidden px-4 py-3 text-right text-fg-muted lg:table-cell">{money(g.expenseShare)}</td>
                <td className={cn('px-5 py-3 text-right font-bold', g.profit < 0 ? 'text-danger' : 'text-success')}>{money(g.profit)}</td>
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
        <AttentionCard
          icon={<AlertTriangle />}
          title={tr('Должники')}
          count={a.debtors.length}
          tone="danger"
          to="/admin/finance"
          empty={tr('Просроченных оплат нет')}
        >
          {a.debtors.map((x) => (
            <Row key={x.parentId} to={`/admin/families/${x.parentId}`} title={x.parentName} sub={`${x.children} · ${phone(x.phone)}`} right={money(x.debt)} />
          ))}
        </AttentionCard>
        <AttentionCard
          icon={<CalendarClock />}
          title={tr('Оплаты на этой неделе')}
          count={a.dueSoon.length}
          tone="warning"
          to="/admin/finance"
          empty={tr('Ближайших сроков нет')}
        >
          {a.dueSoon.map((x) => (
            <Row
              key={x.id}
              to={`/admin/finance?invoice=${x.id}`}
              title={x.studentName}
              sub={tr('до {0} · {1}', shortDate(x.dueDate), x.parentName)}
              right={money(x.left)}
            />
          ))}
        </AttentionCard>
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
