import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { MonthPicker, MoneyInput } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Table, Td, Th, Tr } from '@/components/ui/data';
import { Field, Input, NativeSelect } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { Card, Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { currentPeriod, type Expense, monthLabel, periodEnd } from '@/lib/finance';
import { date, money } from '@/lib/format';
import { tr } from '@/lib/i18n';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Не получилось'));
const PALETTE = ['bg-brand-500', 'bg-violet-500', 'bg-amber-500', 'bg-emerald-500', 'bg-rose-500', 'bg-cyan-500', 'bg-slate-400'];

export default function ExpensesPage() {
  const [period, setPeriod] = React.useState(currentPeriod());
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['expenses', period], queryFn: () => api<Expense[]>('/expenses', { query: { from: period, to: periodEnd(period) } }) });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<Record<string, unknown>>('/settings'), staleTime: 60_000 });
  const categories = (settings.data?.['expenses.categories'] as string[] | undefined) ?? ['Аренда', 'Прочее']; // i18n-ignore: stored values
  const [edit, setEdit] = React.useState<Expense | 'new' | null>(null);
  const [remove, setRemove] = React.useState<Expense | null>(null);

  const items = list.data ?? [];
  const total = items.reduce((s, e) => s + e.amount, 0);
  const byCat = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const e of items) m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);

  return (
    <>
      <PageHeader
        title={tr('Расходы')}
        description={tr('Аренда, наборы, реклама — всё, что нужно для расчёта прибыли центра.')}
        actions={
          <>
            <MonthPicker value={period} onChange={setPeriod} max={currentPeriod()} />
            <Button onClick={() => setEdit('new')}>
              <Plus /> {tr('Расход')}
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="h-fit p-5">
          <div className="text-[13px] font-semibold text-fg-subtle">
            {tr('Всего за')} {monthLabel(period, false).toLowerCase()}
          </div>
          <div className="tabular mt-1 text-3xl font-extrabold tracking-tight text-fg">{money(total)}</div>
          {byCat.length > 0 && (
            <>
              <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                {byCat.map(([c, v], i) => (
                  <div key={c} className={PALETTE[i % PALETTE.length]} style={{ width: `${(v / total) * 100}%` }} />
                ))}
              </div>
              <ul className="mt-4 grid gap-2.5">
                {byCat.map(([c, v], i) => (
                  <li key={c} className="flex items-center gap-2 text-sm">
                    <span className={`size-2.5 shrink-0 rounded-full ${PALETTE[i % PALETTE.length]}`} />
                    <span className="min-w-0 flex-1 truncate text-fg-muted">{tr(c)}</span>
                    <span className="tabular font-semibold text-fg">{money(v)}</span>
                    <span className="tabular w-10 text-right text-xs text-fg-subtle">{Math.round((v / total) * 100)}%</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card className="overflow-hidden">
          {list.isLoading ? (
            <div className="grid gap-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-11" />
              ))}
            </div>
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<ReceiptText />}
              title={tr('Расходов за месяц нет')}
              action={<Button onClick={() => setEdit('new')}>{tr('Добавить расход')}</Button>}
            />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{tr('Дата')}</Th>
                  <Th>{tr('Категория')}</Th>
                  <Th className="hidden sm:table-cell">{tr('Комментарий')}</Th>
                  <Th className="text-right">{tr('Сумма')}</Th>
                  <Th className="w-20" />
                </tr>
              </thead>
              <tbody>
                {items.map((e) => (
                  <Tr key={e.id}>
                    <Td className="tabular whitespace-nowrap text-fg-muted">{date(e.date, 'd MMM')}</Td>
                    <Td className="font-semibold text-fg">{e.category}</Td>
                    <Td className="hidden max-w-[280px] truncate text-fg-subtle sm:table-cell">{e.comment ?? '—'}</Td>
                    <Td className="tabular text-right font-bold text-fg">{money(e.amount)}</Td>
                    <Td>
                      <div className="flex justify-end">
                        <Button variant="ghost" size="icon-sm" aria-label={tr('Изменить')} onClick={() => setEdit(e)}>
                          <Pencil />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={tr('Удалить')} onClick={() => setRemove(e)}>
                          <Trash2 />
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      <ExpenseDialog value={edit} categories={categories} onClose={() => setEdit(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['expenses'] })} />
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(o) => !o && setRemove(null)}
        tone="danger"
        title={tr('Удалить расход?')}
        description={remove ? `${remove.category} · ${money(remove.amount)}` : undefined}
        confirmText={tr('Удалить')}
        onConfirm={async () => {
          try {
            await api(`/expenses/${remove!.id}`, { method: 'DELETE' });
            toast.success(tr('Удалено'));
            qc.invalidateQueries({ queryKey: ['expenses'] });
            setRemove(null);
          } catch (e) {
            toast.error(errText(e));
          }
        }}
      />
    </>
  );
}

function ExpenseDialog({
  value,
  categories,
  onClose,
  onSaved,
}: {
  value: Expense | 'new' | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const e = value && value !== 'new' ? value : null;
  const [f, setF] = React.useState({ category: categories[0], amount: null as number | null, date: new Date().toLocaleDateString('sv-SE'), comment: '' });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!value) return;
    setF(
      e
        ? { category: e.category, amount: e.amount, date: e.date, comment: e.comment ?? '' }
        : { category: categories[0], amount: null, date: new Date().toLocaleDateString('sv-SE'), comment: '' },
    );
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = e && !categories.includes(e.category) ? [e.category, ...categories] : categories;
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!f.amount || f.amount <= 0) return toast.error(tr('Укажите сумму'));
    setBusy(true);
    try {
      await api(e ? `/expenses/${e.id}` : '/expenses', { method: e ? 'PATCH' : 'POST', body: { ...f, comment: f.comment || null } });
      toast.success(tr('Сохранено'));
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="sm"
        title={e ? tr('Расход') : tr('Новый расход')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" form="expense-form" loading={busy}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <form id="expense-form" onSubmit={submit} className="grid gap-4">
          <Field label={tr('Категория')}>
            <NativeSelect value={f.category} onChange={(ev) => setF({ ...f, category: ev.target.value })}>
              {options.map((c) => (
                <option key={c} value={c}>
                  {tr(c)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Сумма')} required>
            <MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} autoFocus />
          </Field>
          <Field label={tr('Дата')}>
            <Input type="date" value={f.date} onChange={(ev) => setF({ ...f, date: ev.target.value })} />
          </Field>
          <Field label={tr('Комментарий')}>
            <Input value={f.comment} onChange={(ev) => setF({ ...f, comment: ev.target.value })} />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
