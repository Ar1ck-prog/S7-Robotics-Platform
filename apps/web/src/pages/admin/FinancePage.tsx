import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Banknote, FileStack, Receipt, Search, Sparkles, Wallet } from 'lucide-react';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { InvoiceDialog } from '@/components/finance/InvoiceDialog';
import { PaymentLookupDialog } from '@/components/finance/PaymentLookupDialog';
import { InvoiceStatusBadge, MonthPicker, PaidBar } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Segmented, StatTile, Table, Td, Th, Tr } from '@/components/ui/data';
import { SearchInput } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Card, Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { currentPeriod, type Invoice, type InvoiceSummary, monthLabel, shiftPeriod } from '@/lib/finance';
import { money, shortDate } from '@/lib/format';
import { tr } from '@/lib/i18n';

type Filter = 'all' | 'unpaid' | 'overdue' | 'paid';

export default function FinancePage() {
  const [params, setParams] = useSearchParams();
  const period = params.get('period') ?? currentPeriod();
  const openId = params.get('invoice');
  const [filter, setFilter] = React.useState<Filter>('all');
  const [q, setQ] = React.useState('');
  const [genOpen, setGenOpen] = React.useState(false);
  const [lookupOpen, setLookupOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const qc = useQueryClient();
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v === null ? next.delete(k) : next.set(k, v);
    setParams(next, { replace: true });
  };

  const data = useQuery({
    queryKey: ['invoices', period],
    queryFn: () => api<{ items: Invoice[]; summary: InvoiceSummary }>('/invoices', { query: { period } }),
  });
  const items = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data.data?.items ?? []).filter((i) => {
      if (filter === 'unpaid' && !['unpaid', 'partial', 'overdue'].includes(i.status)) return false;
      if (filter === 'overdue' && i.status !== 'overdue') return false;
      if (filter === 'paid' && i.status !== 'paid') return false;
      return !s || i.studentName.toLowerCase().includes(s) || i.parentName.toLowerCase().includes(s) || i.parentPhone.includes(s);
    });
  }, [data.data, filter, q]);
  const sum = data.data?.summary;
  const counts = React.useMemo(() => {
    const all = data.data?.items ?? [];
    return {
      unpaid: all.filter((i) => ['unpaid', 'partial', 'overdue'].includes(i.status)).length,
      overdue: all.filter((i) => i.status === 'overdue').length,
    };
  }, [data.data]);

  const generate = async () => {
    setBusy(true);
    try {
      const r = await api<{ created: number; total: number }>('/invoices/generate', { body: { period } });
      toast.success(r.created ? tr('Создано начислений: {0} на {1}', r.created, money(r.total)) : tr('Новых начислений нет — все договоры уже учтены'));
      setGenOpen(false);
      qc.invalidateQueries({ queryKey: ['invoices'] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Не получилось'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={tr('Финансы')}
        description={tr('Начисления по договорам, оплаты и долги. Оплата принимается вне системы — здесь только учёт.')}
        actions={
          <>
            <Button variant="secondary" onClick={() => setLookupOpen(true)}>
              <Search /> {tr('По номеру')}
            </Button>
            <MonthPicker value={period} onChange={(p) => set({ period: p })} max={shiftPeriod(currentPeriod(), 1)} />
            <Button onClick={() => setGenOpen(true)}>
              <Sparkles /> {tr('Сформировать')}
            </Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {sum ? (
          <>
            <StatTile label={tr('Начислено')} value={money(sum.billed)} icon={<Receipt />} hint={tr('{0} начислений', data.data!.items.length)} />
            <StatTile
              label={tr('Оплачено')}
              value={money(sum.paid)}
              icon={<Wallet />}
              tone="success"
              hint={sum.billed ? tr('{0}% собрано', Math.round((sum.paid / sum.billed) * 100)) : undefined}
            />
            <StatTile label={tr('Ожидаем')} value={money(sum.debt)} icon={<Banknote />} tone="warning" hint={tr('{0} к оплате', counts.unpaid)} />
            <StatTile label={tr('Просрочено')} value={money(sum.overdue)} icon={<AlertTriangle />} tone="danger" hint={tr('{0} семей', counts.overdue)} />
          </>
        ) : (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[108px] rounded-2xl" />)
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between">
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: tr('Все') },
              { value: 'unpaid', label: tr('К оплате{0}', counts.unpaid ? ` · ${counts.unpaid}` : '') },
              { value: 'overdue', label: tr('Просрочено{0}', counts.overdue ? ` · ${counts.overdue}` : '') },
              { value: 'paid', label: tr('Оплачено') },
            ]}
          />
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Ребёнок, родитель, телефон')} className="sm:w-72" />
        </div>
        {data.isLoading ? (
          <div className="grid gap-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : data.error ? (
          <ErrorState error={data.error} onRetry={() => data.refetch()} />
        ) : !data.data?.items.length ? (
          <EmptyState
            icon={<FileStack />}
            title={tr('За {0} начислений нет', monthLabel(period, false).toLowerCase())}
            description={tr('Начисления создаются автоматически 1-го числа. Можно сформировать их сейчас — повторный запуск ничего не задвоит.')}
            action={
              <Button onClick={() => setGenOpen(true)}>
                <Sparkles /> {tr('Сформировать начисления')}
              </Button>
            }
          />
        ) : !items.length ? (
          <EmptyState compact title={tr('Ничего не найдено')} description={tr('Измените фильтр или поиск')} />
        ) : (
          <>
            {/* phones: cards */}
            <ul className="divide-y divide-line md:hidden">
              {items.map((i) => (
                <li key={i.id}>
                  <button className="flex w-full flex-col gap-2 px-4 py-3 text-left active:bg-surface-2" onClick={() => set({ invoice: i.id })}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-fg">{i.studentName}</span>
                      <InvoiceStatusBadge status={i.status} size="sm" />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-fg-subtle">{i.parentName}</span>
                      <span className="tabular font-bold text-fg">{money(i.amount)}</span>
                    </div>
                    <PaidBar paid={i.paidAmount} amount={i.amount} />
                  </button>
                </li>
              ))}
            </ul>
            {/* desktop: table */}
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>{tr('Ребёнок')}</Th>
                    <Th>{tr('Родитель')}</Th>
                    <Th>{tr('Тариф')}</Th>
                    <Th className="text-right">{tr('Сумма')}</Th>
                    <Th className="w-40">{tr('Оплачено')}</Th>
                    <Th>{tr('Срок')}</Th>
                    <Th>{tr('Статус')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <Tr key={i.id} onClick={() => set({ invoice: i.id })}>
                      <Td>
                        <div className="font-semibold text-fg">{i.studentName}</div>
                        <div className="text-xs text-fg-subtle">{i.contractNumber}</div>
                      </Td>
                      <Td className="text-fg-muted">{i.parentName}</Td>
                      <Td className="max-w-[220px] truncate text-fg-muted">{i.breakdown.tariffName}</Td>
                      <Td className="tabular text-right font-bold text-fg">
                        {money(i.amount)}
                        {i.breakdown.recalcTotal !== 0 && (
                          <div className="text-xs font-semibold text-success">
                            {money(i.breakdown.recalcTotal)} {tr('зачёт')}
                          </div>
                        )}
                      </Td>
                      <Td>
                        <div className="tabular mb-1 text-xs text-fg-subtle">{money(i.paidAmount)}</div>
                        <PaidBar paid={i.paidAmount} amount={i.amount} />
                      </Td>
                      <Td className="tabular whitespace-nowrap text-fg-muted">{shortDate(i.dueDate)}</Td>
                      <Td>
                        <InvoiceStatusBadge status={i.status} size="sm" />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </>
        )}
      </Card>

      <PaymentLookupDialog
        open={lookupOpen}
        onOpenChange={setLookupOpen}
        onSelect={(invoiceId) => {
          setLookupOpen(false);
          set({ invoice: invoiceId });
        }}
      />
      <InvoiceDialog id={openId} onOpenChange={(o) => !o && set({ invoice: null })} />
      <ConfirmDialog
        open={genOpen}
        onOpenChange={setGenOpen}
        title={tr('Сформировать начисления за {0}?', monthLabel(period, false).toLowerCase())}
        description={tr(
          'По всем действующим договорам: тариф, скидка и зачёты за пропуски и отмены прошлого месяца. Уже созданные начисления не меняются, родители получат уведомление.',
        )}
        confirmText={tr('Сформировать')}
        loading={busy}
        onConfirm={generate}
      />
    </>
  );
}
