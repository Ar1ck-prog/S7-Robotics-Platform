import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Calculator, Coins, HandCoins, Pencil, RotateCcw, Settings2, Users } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { MonthPicker, MoneyInput } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, StatTile } from '@/components/ui/data';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Avatar, Badge, Card, Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { currentPeriod, monthLabel, PAY_SCHEME, type PayrollRow, PAYROLL_STATUS, type PayrollStatus, type PayScheme, type PaySchemeType } from '@/lib/finance';
import { money } from '@/lib/format';
import { tr } from '@/lib/i18n';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Не получилось'));
const rateLabel = (type: PaySchemeType | null, rate: number | null) =>
  !type || rate === null
    ? tr('Схема не задана')
    : type === 'percent'
      ? tr('{0}% от начислений групп', rate / 100)
      : `${money(rate)} ${PAY_SCHEME[type].unit.replace('₸ ', '')}`;

export default function PayrollPage() {
  const [period, setPeriod] = React.useState(currentPeriod());
  const qc = useQueryClient();
  const rows = useQuery({ queryKey: ['payroll', period], queryFn: () => api<PayrollRow[]>('/payroll', { query: { period } }) });
  const schemes = useQuery({ queryKey: ['payroll', 'schemes'], queryFn: () => api<PayScheme[]>('/payroll/schemes') });
  const [busy, setBusy] = React.useState(false);
  const [edit, setEdit] = React.useState<PayrollRow | null>(null);
  const [scheme, setScheme] = React.useState<PayScheme | null>(null);

  const calculate = async () => {
    setBusy(true);
    try {
      qc.setQueryData(['payroll', period], await api<PayrollRow[]>('/payroll/calculate', { body: { period } }));
      toast.success(tr('Черновики пересчитаны по фактическим занятиям'));
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const setStatus = async (r: PayrollRow, status: PayrollStatus) => {
    try {
      await api(`/payroll/${r.id}`, { method: 'PATCH', body: { status } });
      toast.success(
        status === 'approved' ? tr('Утверждено — ментор видит сумму') : status === 'paid' ? tr('Отмечено выплаченным') : tr('Возвращено в черновик'),
      );
      qc.invalidateQueries({ queryKey: ['payroll', period] });
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const list = rows.data ?? [];
  const total = list.reduce((s, r) => s + r.total, 0);
  const paid = list.filter((r) => r.status === 'paid').reduce((s, r) => s + r.total, 0);
  const missing = (schemes.data ?? []).filter((s) => !s.type && s.status === 'active');

  return (
    <>
      <PageHeader
        title={tr('Зарплаты')}
        description={tr('Начисления менторам по проведённым занятиям и посещаемости. Утверждённые суммы не пересчитываются.')}
        actions={
          <>
            <MonthPicker value={period} onChange={setPeriod} max={currentPeriod()} />
            <Button onClick={calculate} loading={busy}>
              <Calculator /> {tr('Рассчитать')}
            </Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={tr('Фонд за месяц')} value={money(total)} icon={<Coins />} />
        <StatTile label={tr('Выплачено')} value={money(paid)} icon={<HandCoins />} tone="success" />
        <StatTile label={tr('Занятий проведено')} value={list.reduce((s, r) => s + r.lessons, 0)} icon={<BadgeCheck />} tone="neutral" />
        <StatTile label={tr('Посещений')} value={list.reduce((s, r) => s + r.students, 0)} icon={<Users />} tone="neutral" />
      </div>

      {missing.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          <Settings2 className="size-4" /> {tr('Нет схемы оплаты:')} {missing.map((m) => m.mentorName).join(', ')}{' '}
          {tr('— задайте её ниже, иначе начисление не посчитается.')}
        </div>
      )}

      {rows.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
      ) : rows.error ? (
        <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Calculator />}
            title={tr('За {0} ещё не считали', monthLabel(period, false).toLowerCase())}
            description={tr('Нажмите «Рассчитать»: система возьмёт проведённые занятия, отметки посещаемости и начисления групп.')}
            action={
              <Button onClick={calculate} loading={busy}>
                <Calculator /> {tr('Рассчитать')}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((r) => (
            <Card key={r.id} className="flex flex-col p-5">
              <div className="flex items-start gap-3">
                <Avatar name={r.mentorName} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-fg">{r.mentorName}</div>
                  <div className="text-xs text-fg-subtle">{r.breakdown.scheme ? PAY_SCHEME[r.breakdown.scheme].label : '—'}</div>
                </div>
                <Badge size="sm" tone={PAYROLL_STATUS[r.status].tone} dot>
                  {PAYROLL_STATUS[r.status].label}
                </Badge>
              </div>
              <div className="tabular mt-4 text-3xl font-extrabold tracking-tight text-fg">{money(r.total)}</div>
              <div className="mt-1 text-sm text-fg-subtle">{r.breakdown.formula}</div>
              <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-surface-2/60 p-3 text-center">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{tr('Занятий')}</dt>
                  <dd className="tabular font-bold text-fg">{r.lessons}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{tr('Посещений')}</dt>
                  <dd className="tabular font-bold text-fg">{r.students}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{tr('Выручка групп')}</dt>
                  <dd className="tabular truncate font-bold text-fg">{money(r.revenue)}</dd>
                </div>
              </dl>
              {(r.bonus > 0 || r.deduction > 0 || r.comment) && (
                <div className="mt-3 grid gap-1 text-sm">
                  {r.bonus > 0 && (
                    <div className="text-success">
                      + {money(r.bonus)} {tr('премия')}
                    </div>
                  )}
                  {r.deduction > 0 && (
                    <div className="text-danger">
                      − {money(r.deduction)} {tr('удержание')}
                    </div>
                  )}
                  {r.comment && <div className="text-fg-subtle">{r.comment}</div>}
                </div>
              )}
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                {r.status === 'draft' && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => setEdit(r)}>
                      <Pencil /> {tr('Премия / удержание')}
                    </Button>
                    <Button size="sm" onClick={() => setStatus(r, 'approved')}>
                      <BadgeCheck /> {tr('Утвердить')}
                    </Button>
                  </>
                )}
                {r.status === 'approved' && (
                  <>
                    <Button size="sm" variant="success" onClick={() => setStatus(r, 'paid')}>
                      <HandCoins /> {tr('Выплачено')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setStatus(r, 'draft')}>
                      <RotateCcw /> {tr('В черновик')}
                    </Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-8 text-[15px] font-bold text-fg">{tr('Схемы оплаты')}</h2>
      <Card className="divide-y divide-line">
        {(schemes.data ?? []).map((s) => (
          <div key={s.mentorId} className="flex items-center gap-3 px-5 py-3">
            <Avatar name={s.mentorName} size={36} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-fg">{s.mentorName}</div>
              <div className={`text-sm ${s.type ? 'text-fg-subtle' : 'text-warning'}`}>
                {s.type ? `${PAY_SCHEME[s.type].label} · ${rateLabel(s.type, s.rate)}` : tr('Схема не задана')}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setScheme(s)}>
              <Settings2 /> {tr('Настроить')}
            </Button>
          </div>
        ))}
      </Card>

      <AdjustDialog row={edit} onClose={() => setEdit(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['payroll', period] })} />
      <SchemeDialog value={scheme} onClose={() => setScheme(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['payroll', 'schemes'] })} />
    </>
  );
}

function AdjustDialog({ row, onClose, onSaved }: { row: PayrollRow | null; onClose: () => void; onSaved: () => void }) {
  const [bonus, setBonus] = React.useState<number | null>(0);
  const [deduction, setDeduction] = React.useState<number | null>(0);
  const [comment, setComment] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (row) {
      setBonus(row.bonus);
      setDeduction(row.deduction);
      setComment(row.comment ?? '');
    }
  }, [row]);
  const total = row ? row.base + (bonus ?? 0) - (deduction ?? 0) : 0;
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="sm"
        title={row?.mentorName ?? ''}
        description={row ? tr('{0} · по схеме {1}', monthLabel(row.period), money(row.base)) : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api(`/payroll/${row!.id}`, { method: 'PATCH', body: { bonus: bonus ?? 0, deduction: deduction ?? 0, comment: comment || null } });
                  toast.success(tr('Сохранено'));
                  onSaved();
                  onClose();
                } catch (e) {
                  toast.error(errText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Премия')}>
            <MoneyInput value={bonus} onChange={setBonus} />
          </Field>
          <Field label={tr('Удержание')}>
            <MoneyInput value={deduction} onChange={setDeduction} />
          </Field>
          <Field label={tr('Комментарий')} hint={tr('Ментор увидит его в своём расчёте')}>
            <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <div className="flex items-center justify-between rounded-xl bg-surface-2 px-4 py-3">
            <span className="text-sm font-semibold text-fg-muted">{tr('Итого')}</span>
            <span className="tabular text-lg font-extrabold text-fg">{money(total)}</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SchemeDialog({ value, onClose, onSaved }: { value: PayScheme | null; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = React.useState<PaySchemeType>('per_lesson');
  const [rate, setRate] = React.useState<number | null>(null);
  const [percent, setPercent] = React.useState('25');
  const [comment, setComment] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!value) return;
    setType(value.type ?? 'per_lesson');
    setRate(value.type && value.type !== 'percent' ? value.rate : null);
    setPercent(value.type === 'percent' && value.rate !== null ? String(value.rate / 100) : '25');
    setComment(value.comment ?? '');
  }, [value]);
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="sm"
        title={tr('Схема оплаты')}
        description={value?.mentorName}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button
              loading={busy}
              onClick={async () => {
                const r = type === 'percent' ? Math.round(Number(percent) * 100) : rate;
                if (r === null || Number.isNaN(r)) return toast.error(tr('Укажите ставку'));
                setBusy(true);
                try {
                  await api(`/payroll/schemes/${value!.mentorId}`, { method: 'PUT', body: { type, rate: r, comment: comment || null } });
                  toast.success(tr('Схема сохранена. Пересчитайте черновики месяца.'));
                  onSaved();
                  onClose();
                } catch (e) {
                  toast.error(errText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Как считаем')}>
            <NativeSelect value={type} onChange={(e) => setType(e.target.value as PaySchemeType)}>
              {(Object.keys(PAY_SCHEME) as PaySchemeType[]).map((k) => (
                <option key={k} value={k}>
                  {PAY_SCHEME[k].label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={type === 'percent' ? tr('Процент') : tr('Ставка')} hint={PAY_SCHEME[type].unit}>
            {type === 'percent' ? (
              <Input type="number" min={0} max={100} step="0.5" value={percent} onChange={(e) => setPercent(e.target.value)} />
            ) : (
              <MoneyInput value={rate} onChange={setRate} />
            )}
          </Field>
          <Field label={tr('Комментарий')}>
            <Input value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
