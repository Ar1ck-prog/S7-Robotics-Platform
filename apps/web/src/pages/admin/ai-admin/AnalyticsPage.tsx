import { useQuery } from '@tanstack/react-query';
import { BarChart3, Bot, CheckCheck, Clock, Hand, Inbox, MessageCircleMore, MessagesSquare, Send, Wallet, XCircle } from 'lucide-react';
import * as React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usd } from '@/components/ai-admin/parts';
import { EmptyState, ErrorState, Segmented, StatTile } from '@/components/ui/data';
import { Card, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { KEY } from '@/lib/ai-admin';
import { shortDate } from '@/lib/format';
import { format, subDays } from 'date-fns';
import { tr } from '@/lib/i18n';

interface Analytics {
  days: number;
  inbound: number;
  outbound: number;
  aiDrafts: number;
  aiApproved: number;
  aiAuto: number;
  aiEdited: number;
  aiRejected: number;
  failed: number;
  delivered: number;
  read: number;
  conversations: number;
  handoffs: number;
  withLead: number;
  medianFirstResponseMin: number | null;
  daily: { day: string; inbound: number; outbound: number }[];
  cost: { usd: number; calls: number; errors: number };
  leads: { status: string; n: number }[];
}

const LEAD_STATUS: Record<string, string> = {
  new: tr('Новые'),
  contacted: tr('Связались'),
  trial: tr('Пробное'),
  contract: tr('Договор'),
  rejected: tr('Отказ'),
};
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
const minutes = (m: number | null) => (m === null ? '—' : m < 1 ? tr('меньше минуты') : m < 90 ? tr('{0} мин', m) : tr('{0} ч', (m / 60).toFixed(1)));

export default function AnalyticsPage() {
  const [days, setDays] = React.useState<'7' | '30' | '90'>('30');
  const q = useQuery({
    queryKey: [KEY, 'analytics', days],
    queryFn: () => api<Analytics>('/ai-admin/analytics', { query: { days } }),
    placeholderData: (p) => p,
  });
  const chart = React.useMemo(() => {
    if (!q.data) return [];
    const byDay = new Map(q.data.daily.map((d) => [d.day, d]));
    const n = q.data.days;
    return Array.from({ length: n }, (_, i) => {
      const key = format(subDays(new Date(), n - 1 - i), 'yyyy-MM-dd');
      const d = byDay.get(key);
      return { key, label: shortDate(key), inbound: d?.inbound ?? 0, outbound: d?.outbound ?? 0 };
    });
  }, [q.data]);

  const picker = (
    <Segmented
      value={days}
      onChange={setDays}
      options={[
        { value: '7', label: tr('7 дней') },
        { value: '30', label: tr('30 дней') },
        { value: '90', label: tr('90 дней') },
      ]}
    />
  );
  if (q.isLoading)
    return (
      <div className="grid gap-4" aria-busy>
        {picker}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;
  const empty = a.inbound + a.outbound + a.conversations + a.aiDrafts === 0;
  const aiSent = a.aiApproved + a.aiAuto;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">
          {tr('За последние')} {a.days} {tr('дн.')}
        </p>
        {picker}
      </div>
      {empty ? (
        <Card className="p-4 sm:p-5">
          <EmptyState
            icon={<BarChart3 />}
            title={tr('Данных за этот период пока нет')}
            description={tr('Когда клиенты начнут писать в WhatsApp, здесь появятся сообщения, работа ИИ, скорость ответа и расходы.')}
          />
        </Card>
      ) : (
        <>
          <section aria-label={tr('Переписка')} className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label={tr('Входящих сообщений')} value={a.inbound} icon={<Inbox />} />
            <StatTile label={tr('Исходящих отправлено')} value={a.outbound} icon={<Send />} />
            <StatTile label={tr('Новых переписок')} value={a.conversations} icon={<MessagesSquare />} />
            <StatTile
              label={tr('Передано человеку')}
              value={a.handoffs}
              icon={<Hand />}
              tone={a.handoffs ? 'warning' : 'neutral'}
              hint={a.conversations ? tr('{0} переписок', pct(a.handoffs, a.conversations)) : undefined}
            />
            <StatTile
              label={tr('Доставлено')}
              value={pct(a.delivered, a.outbound)}
              icon={<CheckCheck />}
              tone="success"
              hint={tr('{0} из {1}', a.delivered, a.outbound)}
            />
            <StatTile
              label={tr('Прочитано')}
              value={pct(a.read, a.outbound)}
              icon={<MessageCircleMore />}
              tone="success"
              hint={tr('{0} из {1}', a.read, a.outbound)}
            />
            <StatTile label={tr('Ошибки отправки')} value={a.failed} icon={<XCircle />} tone={a.failed ? 'danger' : 'neutral'} />
            <StatTile label={tr('Первый ответ (медиана)')} value={minutes(a.medianFirstResponseMin)} icon={<Clock />} tone="neutral" />
          </section>

          <Card className="p-4 sm:p-5 grid gap-3" aria-label={tr('Сообщения по дням')}>
            <h2 className="font-bold">{tr('Сообщения по дням')}</h2>
            <div
              className="h-[260px] w-full sm:h-[300px]"
              role="img"
              aria-label={tr('Столбчатая диаграмма: входящих {0}, исходящих {1} за {2} дней', a.inbound, a.outbound, a.days)}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--s7-line)" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                    minTickGap={24}
                    tick={{ fill: 'var(--s7-fg-subtle)', fontSize: 12 }}
                  />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} tick={{ fill: 'var(--s7-fg-subtle)', fontSize: 12 }} />
                  <Tooltip
                    cursor={{ fill: 'var(--s7-surface-2)' }}
                    contentStyle={{ borderRadius: 12, border: '1px solid var(--s7-line)', background: 'var(--s7-surface)' }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="inbound" name={tr('Входящие')} fill="#1e9be6" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="outbound" name={tr('Исходящие')} fill="#16a34a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-4 sm:p-5 grid content-start gap-3">
              <h2 className="flex items-center gap-2 font-bold">
                <Bot className="size-4 text-brand-500" aria-hidden />
                {tr('Работа ИИ')}
              </h2>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {(
                  [
                    [tr('Черновиков'), a.aiDrafts],
                    [tr('Одобрено людьми'), a.aiApproved],
                    [tr('Отправлено автоматически'), a.aiAuto],
                    [tr('С правкой'), a.aiEdited],
                    [tr('Отклонено'), a.aiRejected],
                    [tr('Ответов отправлено'), aiSent],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-surface-2 px-3 py-2">
                    <dt className="text-xs text-fg-subtle">{k}</dt>
                    <dd className="tabular text-lg font-bold">{v}</dd>
                  </div>
                ))}
              </dl>
              {a.aiDrafts > 0 && (
                <p className="text-xs text-fg-subtle">
                  {tr('Принято без правок:')} {pct(Math.max(a.aiApproved - a.aiEdited, 0), a.aiDrafts)} {tr('черновиков.')}
                </p>
              )}
            </Card>
            <Card className="p-4 sm:p-5 grid content-start gap-3">
              <h2 className="flex items-center gap-2 font-bold">
                <Wallet className="size-4 text-brand-500" aria-hidden />
                {tr('Расходы на ИИ')}
              </h2>
              <p className="tabular text-2xl font-extrabold">{usd(a.cost.usd, 4)}</p>
              <p className="text-sm text-fg-subtle">
                {tr('Запросов:')} {a.cost.calls}
                {tr(', с ошибкой:')} <span className={a.cost.errors ? 'font-semibold text-danger' : ''}>{a.cost.errors}</span>
                {a.cost.calls > 0 && (
                  <>
                    {' '}
                    {tr('· в среднем')} {usd(a.cost.usd / a.cost.calls, 5)} {tr('за запрос')}
                  </>
                )}
              </p>
            </Card>
            <Card className="p-4 sm:p-5 grid content-start gap-3">
              <h2 className="flex items-center gap-2 font-bold">
                <Inbox className="size-4 text-brand-500" aria-hidden />
                {tr('Заявки из WhatsApp')}
              </h2>
              {a.leads.length ? (
                <ul className="grid gap-1.5 text-sm">
                  {a.leads.map((l) => (
                    <li key={l.status} className="flex justify-between rounded-lg bg-surface-2 px-3 py-1.5">
                      <span>{LEAD_STATUS[l.status] ?? l.status}</span>
                      <b className="tabular">{l.n}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-fg-subtle">
                  {tr('За период заявок нет. Переписок с заявкой:')} {a.withLead}.
                </p>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
