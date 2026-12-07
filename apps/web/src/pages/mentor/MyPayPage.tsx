import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, CalendarCheck, Info, Users, Wallet } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader, SectionTitle } from '@/components/ui/data';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { monthLabel, PAY_SCHEME, type PaySchemeType, type PayrollRow, PAYROLL_STATUS } from '@/lib/finance';
import { money } from '@/lib/format';
import { tr } from '@/lib/i18n';

interface MyPay {
  scheme: { type: PaySchemeType; rate: number; comment: string | null } | null;
  estimate: { period: string; lessons: number; students: number; revenue: number; base: number; formula: string } | null;
  history: Omit<PayrollRow, 'mentorId' | 'mentorName' | 'revenue' | 'approvedAt'>[];
}

export default function MyPayPage() {
  const q = useQuery({ queryKey: ['payroll', 'my'], queryFn: () => api<MyPay>('/payroll/my') });
  const d = q.data;
  return (
    <>
      <PageHeader title={tr('Моя зарплата')} description={tr('Считается по проведённым занятиям и отметкам посещаемости.')} />
      {q.isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-60 rounded-2xl" />
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d?.scheme ? (
        <Card>
          <EmptyState
            icon={<Wallet />}
            title={tr('Схема оплаты ещё не задана')}
            description={tr('Администратор настроит её в разделе «Зарплаты» — после этого здесь появится расчёт.')}
          />
        </Card>
      ) : (
        <div className="grid gap-6">
          {d.estimate && (
            <Card className="relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-brand-500/10 blur-3xl" aria-hidden />
              <div className="flex items-center gap-2 text-[13px] font-semibold text-fg-subtle">
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60" />
                  <span className="relative inline-flex size-2 rounded-full bg-brand-500" />
                </span>
                {monthLabel(d.estimate.period)} {tr('· предварительно')}
              </div>
              <div className="tabular mt-2 text-4xl font-extrabold tracking-tight text-fg">{money(d.estimate.base)}</div>
              <div className="mt-1 text-sm text-fg-muted">{d.estimate.formula}</div>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:max-w-md">
                <div className="flex items-center gap-3 rounded-xl bg-surface-2/70 px-3 py-2.5">
                  <CalendarCheck className="size-5 text-primary" />
                  <div>
                    <div className="tabular text-lg font-bold text-fg">{d.estimate.lessons}</div>
                    <div className="text-xs text-fg-subtle">{tr('занятий проведено')}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-xl bg-surface-2/70 px-3 py-2.5">
                  <Users className="size-5 text-primary" />
                  <div>
                    <div className="tabular text-lg font-bold text-fg">{d.estimate.students}</div>
                    <div className="text-xs text-fg-subtle">{tr('посещений детей')}</div>
                  </div>
                </div>
              </div>
              <p className="mt-4 flex items-start gap-2 text-xs text-fg-subtle">
                <Info className="mt-px size-3.5 shrink-0" /> {tr('Сумма растёт по мере проведения занятий. Итог за месяц утверждает администратор.')}
              </p>
            </Card>
          )}

          <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
            <Badge tone="brand">{PAY_SCHEME[d.scheme.type].label}</Badge>
            {d.scheme.type === 'percent'
              ? tr('{0}% от начислений ваших групп', d.scheme.rate / 100)
              : `${money(d.scheme.rate)} · ${PAY_SCHEME[d.scheme.type].unit.replace('₸ ', '')}`}
            {d.scheme.comment && <span className="text-fg-subtle">· {d.scheme.comment}</span>}
          </div>

          <section>
            <SectionTitle>{tr('История')}</SectionTitle>
            {d.history.length === 0 ? (
              <Card>
                <EmptyState compact icon={<BadgeCheck />} title={tr('Утверждённых начислений пока нет')} />
              </Card>
            ) : (
              <Card className="divide-y divide-line">
                {d.history.map((h) => (
                  <div key={h.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-fg">{monthLabel(h.period)}</div>
                      <div className="text-sm text-fg-subtle">
                        {h.breakdown.formula}
                        {h.bonus > 0 && (
                          <span className="text-success">
                            {' '}
                            · +{money(h.bonus)} {tr('премия')}
                          </span>
                        )}
                        {h.deduction > 0 && <span className="text-danger"> · −{money(h.deduction)}</span>}
                      </div>
                      {h.comment && <div className="mt-0.5 text-xs text-fg-subtle">{h.comment}</div>}
                    </div>
                    <div className="text-right">
                      <div className="tabular text-lg font-extrabold text-fg">{money(h.total)}</div>
                      <Badge size="sm" tone={PAYROLL_STATUS[h.status].tone}>
                        {PAYROLL_STATUS[h.status].label}
                      </Badge>
                    </div>
                  </div>
                ))}
              </Card>
            )}
          </section>
        </div>
      )}
    </>
  );
}
