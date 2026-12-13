import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Info,
  Landmark,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Target,
} from 'lucide-react';
import * as React from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { MonthPicker } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { ErrorState, PageHeader, StatTile } from '@/components/ui/data';
import { Field, Input } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card, CardHeader, Skeleton } from '@/components/ui/surface';
import { useAi } from '@/lib/ai';
import { api, ApiError } from '@/lib/api';
import { currentPeriod, monthLabel } from '@/lib/finance';
import { money, time } from '@/lib/format';
import { getLang, tr } from '@/lib/i18n';
import { findingText, type GymReport, type MoneyFinding, type MoneyOverview, type MoneySummary, outflowLabel, type Severity } from '@/lib/money-watch';
import { cn } from '@/lib/utils';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Не получилось'));

const SEVERITY: Record<Severity, { label: string; icon: React.ReactNode; cls: string; tone: 'danger' | 'warning' | 'info' }> = {
  high: { label: tr('Срочно'), icon: <AlertOctagon />, cls: 'bg-danger-soft text-danger', tone: 'danger' },
  medium: { label: tr('Проверить'), icon: <AlertTriangle />, cls: 'bg-warning-soft text-warning', tone: 'warning' },
  low: { label: tr('Уточнить'), icon: <Info />, cls: 'bg-info-soft text-info', tone: 'info' },
};

const TONE_DOT = { danger: 'bg-danger', warning: 'bg-warning', info: 'bg-info', success: 'bg-success' } as const;

/**
 * «Куда уходят деньги» — the money watch: where this month's money went compared with the usual months,
 * and what the automatic check (trained on the gym with known errors) asks the admin to look at.
 */
export default function MoneyWatchPage() {
  const [params, setParams] = useSearchParams();
  const period = params.get('period') ?? currentPeriod();
  const setPeriod = (p: string) => setParams(p === currentPeriod() ? {} : { period: p }, { replace: true });
  const q = useQuery({ queryKey: ['money-watch', period], queryFn: () => api<MoneyOverview>('/money-watch', { query: { period } }) });
  const o = q.data;
  const high = o?.findings.filter((f) => f.severity === 'high').length ?? 0;

  return (
    <>
      <PageHeader
        title={tr('Куда уходят деньги')}
        description={tr('ИИ-контроль расходов: на что тратится центр, что выросло и какие записи стоит проверить.')}
        actions={<MonthPicker value={period} onChange={setPeriod} max={currentPeriod()} />}
      />

      {q.isLoading ? (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : q.error || !o ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label={tr('Пришло оплат')} value={money(o.totals.paid)} icon={<ArrowDownLeft />} tone="success" hint={tr('начислено {0}', money(o.totals.billed))} />
            <StatTile
              label={tr('Ушло')}
              value={money(o.totals.outflow)}
              icon={<ArrowUpRight />}
              tone="neutral"
              hint={tr('расходы {0} · зарплаты {1}', money(o.totals.expenses), money(o.totals.payroll))}
            />
            <StatTile
              label={tr('Прибыль')}
              value={money(o.totals.profit)}
              icon={<Landmark />}
              tone={o.totals.profit >= 0 ? 'brand' : 'danger'}
              hint={tr('начислено − зарплаты − расходы')}
            />
            <StatTile
              label={tr('Что проверить')}
              value={o.findings.length}
              icon={<ScanSearch />}
              tone={high ? 'danger' : o.findings.length ? 'warning' : 'success'}
              hint={high ? tr('срочных: {0}', high) : o.findings.length ? tr('ничего срочного') : tr('всё сходится')}
            />
          </div>

          {!o.billed && (
            <p className="mb-4 flex items-start gap-2 rounded-xl border border-line bg-info-soft/60 px-4 py-3 text-sm text-fg-muted">
              <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
              {tr('Счета за {0} ещё не выставлены — проверка «договор без счёта» включится после начисления.', monthLabel(period, false).toLowerCase())}
            </p>
          )}

          <AiMoneyCard period={period} />

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <div className="grid h-fit gap-4">
              <OutflowsCard o={o} />
              <TrendCard o={o} />
            </div>
            <div className="grid h-fit gap-4">
              <FindingsCard o={o} period={period} />
              <GymCard />
            </div>
          </div>
        </>
      )}
    </>
  );
}

/* ---------------- where the money went ---------------- */

function OutflowsCard({ o }: { o: MoneyOverview }) {
  const max = Math.max(1, ...o.outflows.map((x) => Math.max(x.amount, x.average ?? 0)));
  return (
    <Card>
      <CardHeader icon={<ArrowUpRight />} title={tr('Куда ушли деньги')} description={tr('Статьи месяца против обычного уровня (среднее за 3 прошлых месяца).')} />
      {o.outflows.length === 0 ? (
        <p className="px-5 pb-5 pt-3 text-sm text-fg-muted">
          {tr('Расходов и зарплат за месяц нет.')}{' '}
          <Link to="/admin/expenses" className="font-semibold text-primary hover:underline">
            {tr('Добавить расход')}
          </Link>
        </p>
      ) : (
        <ul className="grid gap-3.5 px-5 pb-5 pt-4">
          {o.outflows.map((x) => {
            const delta = x.average ? (x.amount - x.average) / x.average : null;
            const up = delta !== null && delta > 0.2;
            const down = delta !== null && delta < -0.2;
            return (
              <li key={`${x.kind}:${x.category}`}>
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-semibold text-fg">{outflowLabel(x)}</span>
                  <span className="tabular font-bold text-fg">{money(x.amount)}</span>
                  <span className="tabular w-10 text-right text-xs text-fg-subtle">{Math.round(x.share * 100)}%</span>
                </div>
                <div className="relative mt-1.5 h-2.5 rounded-full bg-surface-2" aria-hidden>
                  <div className={cn('h-full rounded-full', up ? 'bg-warning' : 'bg-brand-500')} style={{ width: `${(x.amount / max) * 100}%` }} />
                  {x.average !== null && x.average > 0 && (
                    <div className="absolute -top-0.5 h-3.5 w-0.5 rounded-full bg-fg/60" style={{ left: `calc(${(x.average / max) * 100}% - 1px)` }} />
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-fg-subtle">
                  {x.average === null ? (
                    <span>{tr('истории нет')}</span>
                  ) : x.average === 0 ? (
                    <span>{tr('раньше не было')}</span>
                  ) : (
                    <span>{tr('обычно {0}', money(x.average))}</span>
                  )}
                  {(up || down) && (
                    <Badge size="sm" tone={up ? 'warning' : 'success'}>
                      {up ? '↑' : '↓'} {Math.abs(Math.round(delta! * 100))}%
                    </Badge>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function TrendCard({ o }: { o: MoneyOverview }) {
  const max = Math.max(1, ...o.trend.map((t) => Math.max(t.paid, t.expenses + t.payroll)));
  return (
    <Card>
      <CardHeader
        icon={<RefreshCw />}
        title={tr('Пришло и ушло за полгода')}
        action={
          <div className="flex items-center gap-3 text-xs text-fg-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-success" aria-hidden />
              {tr('Пришло')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-slate-400" aria-hidden />
              {tr('Ушло')}
            </span>
          </div>
        }
      />
      <div className="grid grid-cols-6 items-end gap-2 px-5 pb-5 pt-4">
        {o.trend.map((t) => {
          const out = t.expenses + t.payroll;
          return (
            <div key={t.period} className="flex flex-col items-center gap-1.5" title={`${monthLabel(t.period)} · ${tr('Пришло')} ${money(t.paid)} · ${tr('Ушло')} ${money(out)}`}>
              <div className="flex h-28 w-full items-end justify-center gap-0.5" aria-hidden>
                <div className="w-1/3 max-w-4 rounded-t bg-success" style={{ height: `${Math.max(2, (t.paid / max) * 100)}%` }} />
                <div className="w-1/3 max-w-4 rounded-t bg-slate-400" style={{ height: `${Math.max(2, (out / max) * 100)}%` }} />
              </div>
              <span className={cn('text-[11px] text-fg-subtle', t.period === o.period && 'font-bold text-fg')}>{monthLabel(t.period, false).slice(0, 3)}</span>
            </div>
          );
        })}
      </div>
      <table className="sr-only">
        <caption>{tr('Пришло и ушло за полгода')}</caption>
        <tbody>
          {o.trend.map((t) => (
            <tr key={t.period}>
              <th scope="row">{monthLabel(t.period)}</th>
              <td>{money(t.paid)}</td>
              <td>{money(t.expenses + t.payroll)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/* ---------------- what to check ---------------- */

function FindingsCard({ o, period }: { o: MoneyOverview; period: string }) {
  const qc = useQueryClient();
  const [dismiss, setDismiss] = React.useState<MoneyFinding | null>(null);
  const [showDone, setShowDone] = React.useState(false);
  const restore = useMutation({
    mutationFn: (key: string) => api('/money-watch/dismissals', { method: 'DELETE', query: { period, key } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['money-watch', period] }),
    onError: (e) => toast.error(errText(e)),
  });

  return (
    <Card>
      <CardHeader
        icon={<ScanSearch />}
        title={tr('Что проверить')}
        description={tr('Двойные записи, переплаты, счета, которые забыли выставить, резкий рост статей и крупные суммы без объяснения.')}
      />
      {o.findings.length === 0 ? (
        <div className="flex items-center gap-3 px-5 pb-5 pt-4">
          <span className="grid size-10 place-items-center rounded-xl bg-success-soft text-success">
            <CheckCircle2 className="size-5" />
          </span>
          <div>
            <p className="font-semibold text-fg">{tr('Всё сходится')}</p>
            <p className="text-sm text-fg-muted">{tr('Проверка не нашла подозрительных записей за этот месяц.')}</p>
          </div>
        </div>
      ) : (
        <ul className="grid gap-2.5 px-5 pb-5 pt-4">
          {o.findings.map((f, i) => (
            <FindingItem key={f.key} f={f} index={i} onDismiss={() => setDismiss(f)} />
          ))}
        </ul>
      )}

      {o.dismissed.length > 0 && (
        <div className="border-t border-line px-5 py-3">
          <button
            type="button"
            className="flex w-full items-center gap-2 text-sm font-semibold text-fg-muted hover:text-fg"
            onClick={() => setShowDone((v) => !v)}
            aria-expanded={showDone}
          >
            <ChevronDown className={cn('size-4 transition-transform', showDone && 'rotate-180')} />
            {tr('Проверено администратором: {0}', o.dismissed.length)}
          </button>
          {showDone && (
            <ul className="mt-2.5 grid gap-2">
              {o.dismissed.map((f) => (
                <li key={f.key} className="flex items-start gap-3 rounded-xl bg-surface-2/60 px-3 py-2.5 text-sm">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-fg">{findingText(f).title}</p>
                    <p className="text-fg-muted">{f.note || findingText(f).text}</p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => restore.mutate(f.key)} disabled={restore.isPending}>
                    <RotateCcw /> {tr('Вернуть')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <DismissDialog finding={dismiss} period={period} onClose={() => setDismiss(null)} />
    </Card>
  );
}

function FindingItem({ f, index, onDismiss }: { f: MoneyFinding; index: number; onDismiss: () => void }) {
  const s = SEVERITY[f.severity];
  const { title, text } = findingText(f);
  return (
    <li className="rounded-xl border border-line p-3.5 animate-rise" style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
      <div className="flex items-start gap-3">
        <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4', s.cls)} aria-hidden>
          {s.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-bold text-fg">{title}</span>
            <Badge size="sm" tone={s.tone}>
              {s.label}
            </Badge>
          </div>
          <p className="mt-1 text-sm leading-snug text-fg-muted">{text}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="soft">
              <Link to={f.link}>
                {tr('Открыть запись')} <ArrowRight />
              </Link>
            </Button>
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              <CheckCircle2 /> {tr('Всё в порядке')}
            </Button>
          </div>
        </div>
        <span className="tabular shrink-0 text-right text-sm font-extrabold text-fg">{money(f.amount)}</span>
      </div>
    </li>
  );
}

function DismissDialog({ finding, period, onClose }: { finding: MoneyFinding | null; period: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = React.useState('');
  React.useEffect(() => setNote(''), [finding]);
  const save = useMutation({
    mutationFn: () => api('/money-watch/dismissals', { method: 'POST', body: { period, key: finding!.key, note: note.trim() || undefined } }),
    onSuccess: () => {
      toast.success(tr('Отмечено как проверенное'));
      void qc.invalidateQueries({ queryKey: ['money-watch', period] });
      onClose();
    },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Dialog open={!!finding} onOpenChange={(v) => !v && onClose()}>
      {finding && (
        <DialogContent
          size="sm"
          title={tr('Всё в порядке?')}
          description={findingText(finding).text}
          footer={
            <>
              <Button variant="secondary" onClick={onClose}>
                {tr('Отмена')}
              </Button>
              <Button loading={save.isPending} onClick={() => save.mutate()}>
                {tr('Да, проверено')}
              </Button>
            </>
          }
        >
          <Field label={tr('Почему всё в порядке (необязательно)')} htmlFor="mw-note">
            <Input id="mw-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={tr('Например: две разные покупки')} />
          </Field>
        </DialogContent>
      )}
    </Dialog>
  );
}

/* ---------------- AI ---------------- */

function AiMoneyCard({ period }: { period: string }) {
  const ai = useAi();
  const lang = getLang();
  const qc = useQueryClient();
  const key = ['money-watch-ai', period, lang];
  const [asked, setAsked] = React.useState(false);
  const q = useQuery({
    queryKey: key,
    queryFn: () => api<MoneySummary>('/ai/money-watch/summary', { query: { period, lang } }),
    enabled: ai.enabled && asked,
    staleTime: 30 * 60_000,
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: () => api<MoneySummary>('/ai/money-watch/summary', { query: { period, lang, refresh: 1 } }),
    onSuccess: (d) => qc.setQueryData(key, d),
    onError: (e) => toast.error(errText(e)),
  });
  React.useEffect(() => setAsked(!!qc.getQueryData(['money-watch-ai', period, lang])), [period, lang, qc]);
  if (!ai.enabled) return null;
  const s = q.data;

  return (
    <Card className="ai-aurora relative mb-4 overflow-hidden p-4 sm:p-5" aria-busy={q.isFetching || refresh.isPending}>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-400 to-violet-500 text-white shadow-brand">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold leading-tight">{tr('ИИ объясняет, куда уходят деньги')}</h2>
          <p className="text-xs text-fg-subtle">
            {s ? tr('По цифрам месяца на {0} · без имён и телефонов', time(s.generatedAt)) : tr('Читает только суммы и статьи — без имён и телефонов.')}
          </p>
        </div>
        {!asked ? (
          <Button size="sm" onClick={() => setAsked(true)}>
            <Sparkles /> {tr('Разобрать месяц')}
          </Button>
        ) : (
          <Button variant="ghost" size="icon-sm" aria-label={tr('Обновить')} title={tr('Обновить')} onClick={() => refresh.mutate()} disabled={refresh.isPending || q.isFetching}>
            <RefreshCw className={cn(refresh.isPending && 'animate-spin')} />
          </Button>
        )}
      </div>
      {asked &&
        (q.isLoading ? (
          <div className="mt-4 grid gap-2">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-14" />
          </div>
        ) : q.isError || !s ? (
          <p className="mt-3 text-sm text-fg-muted">
            {errText(q.error)}{' '}
            <button type="button" className="font-semibold text-primary hover:underline" onClick={() => void q.refetch()}>
              {tr('Повторить')}
            </button>
          </p>
        ) : (
          <>
            <p className="mt-3 text-base font-semibold text-fg">{s.headline}</p>
            <ul className="mt-2.5 grid gap-1.5">
              {s.points.map((p, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-fg-muted">
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', TONE_DOT[p.tone])} aria-hidden />
                  {p.text}
                </li>
              ))}
            </ul>
            {s.advice.length > 0 && (
              <div className="mt-3 rounded-xl border border-line bg-surface/80 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-fg-subtle">{tr('Что сделать')}</p>
                <ol className="mt-1.5 grid list-decimal gap-1 pl-5 text-sm text-fg">
                  {s.advice.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ol>
              </div>
            )}
          </>
        ))}
    </Card>
  );
}

/** How the automatic check scores on the training gym: synthetic months with known errors and traps. */
function GymCard() {
  const q = useQuery({ queryKey: ['money-watch-gym'], queryFn: () => api<GymReport>('/money-watch/gym'), staleTime: Infinity });
  const row = (p: string) => q.data?.rows.find((r) => r.policy === p);
  const det = row('detector');
  const pct = (x?: number) => (x === undefined ? '—' : `${Math.round(x * 100)}%`);
  return (
    <Card>
      <CardHeader
        icon={<Target />}
        title={tr('Насколько можно доверять проверке')}
        description={tr('Проверку тренируют на тренажёре: {0} выдуманных месяцев центра с заранее спрятанными ошибками и ловушками (аренда каждый месяц, оплата двумя половинами, мелкие скидки).', det?.episodes ?? 200)}
      />
      {q.isLoading ? (
        <Skeleton className="mx-5 mb-5 mt-4 h-16" />
      ) : !det ? (
        <p className="px-5 pb-5 pt-3 text-sm text-fg-muted">{tr('Отчёт тренажёра недоступен.')}</p>
      ) : (
        <div className="px-5 pb-5 pt-4">
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              [tr('Точность'), pct(det.precision), tr('находки по делу')],
              [tr('Полнота'), pct(det.recall), tr('ошибок найдено')],
              [tr('Чистые месяцы'), pct(det.cleanPass ?? undefined), tr('без ложных тревог')],
            ].map(([label, value, hint]) => (
              <div key={label} className="rounded-xl bg-surface-2/70 px-2 py-2.5">
                <dt className="text-[11px] font-semibold text-fg-subtle">{label}</dt>
                <dd className="tabular text-xl font-extrabold text-fg">{value}</dd>
                <dd className="text-[11px] text-fg-subtle">{hint}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-fg-subtle">
            {tr('Для сравнения: «молчать всегда» даёт {0} найденных ошибок, «подозревать всё» — точность {1}. Тот же тренажёр готов для обучения ИИ-агента.', pct(row('silent')?.recall), pct(row('flag_all')?.precision))}
          </p>
        </div>
      )}
    </Card>
  );
}
