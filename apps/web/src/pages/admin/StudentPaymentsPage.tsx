import { WhatsApp } from './WhatsApp';
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ErrorState, PageHeader, Segmented, StatTile } from '@/components/ui/data';
import { Field, Input, NativeSelect, SearchInput } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card } from '@/components/ui/surface';
import { MonthPicker } from '@/components/finance/shared';
import { InvoiceDialog } from '@/components/finance/InvoiceDialog';
import { api } from '@/lib/api';
import { currentPeriod } from '@/lib/finance';
import { money, shortDate } from '@/lib/format';
import { useBranches } from '@/lib/queries';
import { tr } from '@/lib/i18n';
import { useSearchParams } from 'react-router';
import FinancePage from './FinancePage';

interface Row { studentPhone?: string | null; subscription?: number | null; dueDay?: number | null; dueDate?: string | null; id: string; studentName: string; branchName: string | null; groupName: string; parentName: string; parentPhone: string; amount: number; paidAmount: number; status: string; paidAt: string | null; method: string; invoiceIds: string[] }

export default function StudentPaymentsPage() {
  const [params, setParams] = useSearchParams();
  const view = params.has('invoice') || params.get('view') === 'invoices' || (!params.has('view') && (params.has('period') || params.has('branchId'))) ? 'invoices' : 'students';
  const setView = (nextView: 'students' | 'invoices') => {
    const next = new URLSearchParams(params);
    next.set('view',nextView);
    if (nextView === 'students') next.delete('invoice');
    setParams(next);
  };
  const [period, setPeriod] = React.useState(currentPeriod);
  const [branchId, setBranchId] = React.useState('');
  const [q, setQ] = React.useState('');
  const [filter, setFilter] = React.useState('all');
  const [edit, setEdit] = React.useState<Row | null>(null);
  const [invoice, setInvoice] = React.useState<string | null>(null);
  const [amount, setAmount] = React.useState('');
  const [paid, setPaid] = React.useState(true);
  const [paidAt, setPaidAt] = React.useState('');
  const [method, setMethod] = React.useState('Kaspi');
  const [busy, setBusy] = React.useState(false);
  const branches = useBranches();
  const qc = useQueryClient();
  const data = useQuery({ enabled: view === 'students', staleTime: 0, queryKey: ['student-payments', period, branchId], queryFn: () => api<Row[]>('/student-payments', { query: { period, branchId: branchId || undefined } }) });
  const all = data.data ?? [];
  const rows = all.filter(r => (filter === 'all' || (filter === 'paid' ? r.status === 'paid' : r.status !== 'paid')) && `${r.studentName} ${r.parentName} ${r.studentPhone || ""} ${r.parentPhone} ${r.groupName}`.toLowerCase().includes(q.toLowerCase().trim()));
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['student-payments'] }); void qc.invalidateQueries({ queryKey: ['invoices'] }); };
  const open = (r: Row) => {
    setEdit(r); setAmount(r.amount || r.subscription ? String((r.amount || r.subscription || 0) / 100) : ''); setPaid(r.status === 'paid' || r.amount === 0);
    setPaidAt(r.paidAt ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })); setMethod(r.method);
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!edit) return;
    const tiyn = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(tiyn) || tiyn < 0 || (paid && tiyn === 0)) return toast.error(tr('Укажите сумму оплаты'));
    setBusy(true);
    try {
      await api(`/student-payments/${edit.id}`, { method: 'PUT', body: { period, amount: tiyn, paid, paidAt, method } });
      toast.success(tr('Сохранено')); setEdit(null); refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : tr('Не получилось')); }
    finally { setBusy(false); }
  };
  return <>
    <div className="mb-4"><Segmented value={view} onChange={setView} options={[{ value: 'students', label: tr('Оплата учеников') }, { value: 'invoices', label: tr('Начисления по договорам') }]} /></div>
    {view === 'invoices' ? <FinancePage /> : <>
      <PageHeader title={tr('Оплаты')} description={tr('Все ученики за выбранный месяц. Отмечайте оплату прямо здесь, даже если договора ещё нет.')} actions={<><MonthPicker value={period} onChange={setPeriod} /><NativeSelect aria-label={tr('Филиал оплаты')} value={branchId} onChange={e => setBranchId(e.target.value)}><option value="">{tr('Все филиалы')}</option>{(branches.data ?? []).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect></>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={tr('Все ученики')} value={all.length} />
        <StatTile label={tr('Оплатили')} value={all.filter(r => r.status === 'paid').length} tone="success" />
        <StatTile label={tr('Не оплатили')} value={all.filter(r => r.status !== 'paid').length} tone="warning" />
        <StatTile label={tr('Получено за месяц')} value={money(all.reduce((n,r) => n+r.paidAmount,0))} />
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap justify-between gap-3 border-b border-line p-4"><Segmented value={filter} onChange={setFilter} options={[{value:'all',label:tr('Все')},{value:'unpaid',label:tr('Не оплатили')},{value:'paid',label:tr('Оплатили')}]} /><SearchInput aria-label={tr('Поиск ученика')} placeholder={tr('Ребёнок, родитель, телефон')} value={q} onChange={e=>setQ(e.target.value)} /></div>
        {data.isLoading ? <p className="p-6">{tr('Загрузка…')}</p> : data.error ? <ErrorState error={data.error} onRetry={()=>data.refetch()} /> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-surface-2 text-fg-subtle"><tr>{['Ученик','Филиал / группа','Сумма','Оплачено','Статус','Действие'].map(t=><th key={t} className="whitespace-nowrap p-4">{tr(t)}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id} className="border-t border-line"><td className="p-4"><div className="font-semibold">{r.studentName}</div><div className="text-xs text-fg-subtle">{r.parentName}{r.parentPhone ? ` · ${r.parentPhone}` : ''}</div>{r.studentPhone && <a className="text-sm text-primary" href={`tel:${r.studentPhone}`}>{r.studentPhone}</a>}<WhatsApp row={r} period={period}/></td><td className="p-4">{r.branchName || '—'}<div className="text-xs text-fg-subtle">{r.groupName || tr('Без группы')}</div></td><td className="p-4 tabular">{r.amount || r.subscription ? money(r.amount || r.subscription || 0) : tr('Не указана')}</td><td className="p-4 tabular">{money(r.paidAmount)}{r.paidAt && <div className="text-xs text-fg-subtle">{shortDate(r.paidAt)}</div>}</td><td className="p-4"><Badge tone={r.status==='paid'?'success':r.status==='partial'?'warning':'neutral'}>{tr(r.status==='paid'?'Оплачено':r.status==='partial'?'Частично':'Не оплачено')}</Badge></td><td className="p-4"><Button size="sm" variant={r.status==='paid'?'secondary':'primary'} onClick={()=>open(r)}>{tr(r.status==='paid'?'Изменить':'Отметить оплату')}</Button></td></tr>)}</tbody></table>{!rows.length && <p className="p-6 text-fg-subtle">{tr('Ничего не найдено')}</p>}</div>}
      </Card>
      <Dialog open={!!edit} onOpenChange={v=>!v&&setEdit(null)}><DialogContent title={edit?.studentName ?? tr('Оплата')} description={tr('Оплата за выбранный месяц')}>
        {edit?.invoiceIds.length ? <div className="grid gap-3"><p>{tr('Оплата по договору учитывается в счёте. Выберите начисление:')}</p>{edit.invoiceIds.map((id,n)=><Button key={id} onClick={()=>{setEdit(null);setInvoice(id);}}>{tr('Открыть счёт')} {n+1}</Button>)}</div> : <form onSubmit={save} className="grid gap-4">
          <Field label={tr('Статус оплаты')}><NativeSelect value={paid?'paid':'unpaid'} onChange={e=>setPaid(e.target.value==='paid')}><option value="paid">{tr('Оплачено')}</option><option value="unpaid">{tr('Не оплачено')}</option></NativeSelect></Field>
          <Field label={tr('Сумма, ₸')} required><Input type="number" min={paid?'0.01':'0'} step="0.01" required value={amount} onChange={e=>setAmount(e.target.value)} /></Field>
          {paid && <Field label={tr('Дата оплаты')} required><Input type="date" required value={paidAt} onChange={e=>setPaidAt(e.target.value)} /></Field>}
          <Field label={tr('Способ оплаты')}><NativeSelect value={method} onChange={e=>setMethod(e.target.value)}>{['Kaspi','Наличные','Карта','Перевод','Другое'].map(m=><option key={m} value={m}>{tr(m)}</option>)}</NativeSelect></Field>
          {!paid && edit?.status==='paid' && <p className="text-sm text-warning">{tr('Сохранение отменит отметку об оплате за этот месяц. Изменение останется в журнале.')}</p>}
          <Button type="submit" loading={busy}>{tr('Сохранить')}</Button>
        </form>}
      </DialogContent></Dialog>
      <InvoiceDialog id={invoice} onOpenChange={open=>{if (!open) {setInvoice(null);refresh();}}} />
    </>}
  </>;
}
