import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, Copy, Download, FileSignature, PartyPopper, Wallet } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { BreakdownList, InvoiceStatusBadge, PaidBar } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, SectionTitle } from '@/components/ui/data';
import { Card, Skeleton } from '@/components/ui/surface';
import { api, download } from '@/lib/api';
import { CONTRACT_STATUS, type ContractStatus, type Invoice, monthLabel, usePublicSettings } from '@/lib/finance';
import { date, money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

interface MyFinance {
  invoices: Invoice[];
  payments: { id: string; amount: number; method: string; paidAt: string; period: string; studentName: string }[];
  contracts: { id: string; number: string; status: ContractStatus; startDate: string; endDate: string | null; studentName: string; tariffName: string }[];
  due: number;
  nearestDueDate: string | null;
  overdue: boolean;
}

export default function PaymentsPage() {
  const q = useQuery({ queryKey: ['finance', 'my'], queryFn: () => api<MyFinance>('/finance/my') });
  const settings = usePublicSettings();
  const [open, setOpen] = React.useState<string | null>(null);
  const d = q.data;
  const req = settings.data?.['center.requisites'];
  const copy = (text: string, label: string) => navigator.clipboard.writeText(text).then(() => toast.success(tr('{0} скопирован', label)));

  return (
    <>
      <PageHeader title={tr('Оплаты')} description={tr('Начисления по договору, история оплат и документы.')} />
      {q.isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d ? null : (
        <div className="grid gap-6">
          {/* banner */}
          {d.due > 0 ? (
            <Card
              className={cn(
                'relative overflow-hidden border-0 p-5 text-white sm:p-6',
                d.overdue ? 'bg-gradient-to-br from-rose-500 to-rose-600' : 'bg-gradient-to-br from-brand-500 to-brand-600',
              )}
            >
              <div className="pointer-events-none absolute -right-10 -top-10 size-48 rounded-full bg-white/15 blur-2xl" aria-hidden />
              <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
                {d.overdue ? <AlertTriangle className="size-4" /> : <Wallet className="size-4" />}
                {d.overdue ? tr('Есть просроченная оплата') : d.nearestDueDate ? tr('К оплате до {0}', date(d.nearestDueDate, 'd MMMM')) : tr('К оплате')}
              </div>
              <div className="tabular mt-2 text-4xl font-extrabold tracking-tight">{money(d.due)}</div>
              {settings.data?.['payments.instructions'] && <p className="mt-3 max-w-xl text-sm text-white/85">{settings.data['payments.instructions']}</p>}
              {req && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    onClick={() => copy(req.kaspiPhone, tr('Номер Kaspi'))}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-3 text-sm font-semibold backdrop-blur transition hover:bg-white/25"
                  >
                    Kaspi {req.kaspiPhone} <Copy className="size-4" />
                  </button>
                  <button
                    onClick={() => copy(req.iban, 'IBAN')}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-3 text-sm font-semibold backdrop-blur transition hover:bg-white/25"
                  >
                    IBAN <Copy className="size-4" />
                  </button>
                </div>
              )}
            </Card>
          ) : (
            <Card className="flex items-center gap-4 p-5">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-success-soft text-success">
                <PartyPopper className="size-6" />
              </span>
              <div>
                <div className="font-bold text-fg">{tr('Всё оплачено')}</div>
                <div className="text-sm text-fg-subtle">{tr('Спасибо! Новое начисление придёт уведомлением в начале месяца.')}</div>
              </div>
            </Card>
          )}

          {/* invoices */}
          <section>
            <SectionTitle>{tr('Начисления')}</SectionTitle>
            {d.invoices.length === 0 ? (
              <Card>
                <EmptyState compact icon={<Wallet />} title={tr('Начислений пока нет')} />
              </Card>
            ) : (
              <div className="grid gap-3">
                {d.invoices.map((i) => {
                  const expanded = open === i.id;
                  return (
                    <Card key={i.id} className="overflow-hidden">
                      <button
                        className="flex w-full items-center gap-3 p-4 text-left sm:p-5"
                        onClick={() => setOpen(expanded ? null : i.id)}
                        aria-expanded={expanded}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-fg">{monthLabel(i.period)}</span>
                            <InvoiceStatusBadge status={i.status} size="sm" />
                          </div>
                          <div className="mt-0.5 truncate text-sm text-fg-subtle">
                            {i.studentName} · {i.status === 'paid' ? tr('оплачено') : tr('до {0}', date(i.dueDate, 'd MMMM'))}
                          </div>
                          {i.status !== 'paid' && i.status !== 'cancelled' && i.paidAmount > 0 && (
                            <PaidBar paid={i.paidAmount} amount={i.amount} className="mt-2 max-w-xs" />
                          )}
                        </div>
                        <div className="text-right">
                          <div className="tabular text-lg font-extrabold text-fg">{money(i.amount)}</div>
                          {i.paidAmount > 0 && i.paidAmount < i.amount && (
                            <div className="tabular text-xs text-fg-subtle">
                              {tr('осталось')} {money(i.amount - i.paidAmount)}
                            </div>
                          )}
                        </div>
                        <ChevronDown className={cn('size-5 shrink-0 text-fg-subtle transition-transform', expanded && 'rotate-180')} />
                      </button>
                      {expanded && (
                        <div className="border-t border-line bg-surface-2/40 p-4 sm:p-5">
                          <BreakdownList lines={i.breakdown.lines} total={i.amount} className="bg-surface" />
                          <p className="mt-3 text-xs text-fg-subtle">
                            {tr(
                              'Стоимость занятия = абонемент / число занятий в месяце. Пропуски по уважительной причине и отменённые центром занятия засчитываются в следующем месяце.',
                            )}
                          </p>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <SectionTitle>{tr('История оплат')}</SectionTitle>
              <Card className="divide-y divide-line">
                {d.payments.length === 0 ? (
                  <p className="px-5 py-6 text-center text-sm text-fg-subtle">{tr('Оплат пока нет')}</p>
                ) : (
                  d.payments.map((p) => (
                    <div key={p.id} className="flex items-center gap-3 px-5 py-3">
                      <CheckCircle2 className="size-5 shrink-0 text-success" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-fg">{date(p.paidAt)}</div>
                        <div className="truncate text-xs text-fg-subtle">
                          {p.method} · {monthLabel(p.period, false)} · {p.studentName}
                        </div>
                      </div>
                      <span className="tabular font-bold text-fg">{money(p.amount)}</span>
                    </div>
                  ))
                )}
              </Card>
            </section>
            <section>
              <SectionTitle>{tr('Договоры')}</SectionTitle>
              <Card className="divide-y divide-line">
                {d.contracts.length === 0 ? (
                  <p className="px-5 py-6 text-center text-sm text-fg-subtle">{tr('Договоров пока нет')}</p>
                ) : (
                  d.contracts.map((c) => (
                    <div key={c.id} className="flex items-center gap-3 px-5 py-3">
                      <FileSignature className="size-5 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-fg">
                          № {c.number} · {c.studentName}
                        </div>
                        <div className="truncate text-xs text-fg-subtle">
                          {c.tariffName} · {CONTRACT_STATUS[c.status].label.toLowerCase()}
                          {c.endDate ? tr(' до {0}', date(c.endDate, 'dd.MM.yyyy')) : ''}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => download(`/contracts/${c.id}/pdf`, tr('Договор {0}.pdf', c.number)).catch(() => toast.error(tr('Не удалось скачать')))}
                      >
                        <Download /> PDF
                      </Button>
                    </div>
                  ))
                )}
              </Card>
              {req && (
                <Card className="mt-3 p-5 text-sm">
                  <div className="font-bold text-fg">{req.legalName}</div>
                  <div className="mt-1 grid gap-0.5 text-fg-subtle">
                    <span>
                      {tr('БИН')} {req.bin}
                    </span>
                    <span>
                      {req.bank}, IBAN {req.iban}
                    </span>
                    <span>
                      {req.address} · {req.phone}
                    </span>
                  </div>
                </Card>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
