import { useQueryClient } from '@tanstack/react-query';
import { Ban, BellPlus, BellRing, Calculator, CircleDollarSign, Clock, Phone, Plus, Trash2, X } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ErrorState, SectionTitle } from '@/components/ui/data';
import { Field, Input, NativeSelect } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { type InvoiceDetails, monthLabel, RECALC_REASON, type RecalcReason, useInvoice, usePublicSettings } from '@/lib/finance';
import { date, dateTime, money, phone } from '@/lib/format';
import { BreakdownList, InvoiceStatusBadge, MoneyInput, PaidBar } from './shared';
import { tr } from '@/lib/i18n';

const today = () => new Date().toLocaleDateString('sv-SE');
const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Не получилось'));

/** Admin invoice card: how it was counted, payments, corrections and reminders. */
export function InvoiceDialog({ id, onOpenChange }: { id: string | null; onOpenChange: (open: boolean) => void }) {
  const q = useInvoice(id);
  const qc = useQueryClient();
  const refresh = (data?: InvoiceDetails) => {
    if (data) qc.setQueryData(['invoice', id], data);
    else qc.invalidateQueries({ queryKey: ['invoice', id] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
    qc.invalidateQueries({ queryKey: ['contracts'] });
  };
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const inv = q.data;

  return (
    <Dialog open={!!id} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        title={inv ? `${inv.studentName} · ${monthLabel(inv.period)}` : tr('Начисление')}
        description={inv ? tr('Договор {0} · оплатить до {1}', inv.contractNumber, date(inv.dueDate)) : undefined}
      >
        {q.isLoading ? (
          <div className="grid gap-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : inv ? (
          <div className="grid gap-6">
            <div className="rounded-2xl border border-line bg-gradient-to-br from-primary-soft/60 to-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{tr('Начислено')}</div>
                  <div className="tabular mt-1 text-3xl font-extrabold tracking-tight text-fg">{money(inv.amount)}</div>
                </div>
                <InvoiceStatusBadge status={inv.status} />
              </div>
              <PaidBar paid={inv.paidAmount} amount={inv.amount} className="mt-4" />
              <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
                <span className="text-fg-muted">
                  {tr('Оплачено')} <b className="tabular text-fg">{money(inv.paidAmount)}</b>
                </span>
                {inv.status !== 'cancelled' && inv.amount > inv.paidAmount && (
                  <span className="text-fg-muted">
                    {tr('Осталось')} <b className="tabular text-fg">{money(inv.amount - inv.paidAmount)}</b>
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-center gap-2 border-t border-line/70 pt-3 text-sm text-fg-muted">
                <Phone className="size-4 text-fg-subtle" />
                <span className="truncate">{inv.parentName}</span>
                <a className="tabular font-semibold text-primary hover:underline" href={`tel:${inv.parentPhone}`}>
                  {phone(inv.parentPhone)}
                </a>
              </div>
            </div>

            <section>
              <SectionTitle>{tr('Как посчитано')}</SectionTitle>
              <BreakdownList lines={inv.breakdown.lines} total={inv.amount} />
            </section>

            <PaymentsSection inv={inv} onChange={refresh} />
            {inv.status !== 'cancelled' && <RecalcSection inv={inv} onChange={() => refresh()} />}
            <RemindersSection inv={inv} onChange={() => refresh()} />

            {inv.status !== 'cancelled' && inv.paidAmount === 0 && (
              <div className="flex justify-end border-t border-line pt-4">
                <Button variant="danger-soft" size="sm" onClick={() => setCancelOpen(true)}>
                  <Ban /> {tr('Отменить начисление')}
                </Button>
              </div>
            )}
            <ConfirmDialog
              open={cancelOpen}
              onOpenChange={setCancelOpen}
              tone="danger"
              title={tr('Отменить начисление?')}
              description={tr('Родитель больше не увидит его к оплате, напоминания остановятся. Перерасчёты перейдут в следующее начисление.')}
              confirmText={tr('Отменить начисление')}
              loading={busy}
              onConfirm={async () => {
                setBusy(true);
                try {
                  await api(`/invoices/${inv.id}/cancel`, { method: 'POST', body: {} });
                  toast.success(tr('Начисление отменено'));
                  setCancelOpen(false);
                  refresh();
                } catch (e) {
                  toast.error(errText(e));
                } finally {
                  setBusy(false);
                }
              }}
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PaymentsSection({ inv, onChange }: { inv: InvoiceDetails; onChange: (d?: InvoiceDetails) => void }) {
  const settings = usePublicSettings();
  const methods = settings.data?.['payments.methods'] ?? ['Наличные', 'Kaspi-перевод']; // i18n-ignore: stored values
  const left = Math.max(0, inv.amount - inv.paidAmount);
  const [open, setOpen] = React.useState(false);
  const [amount, setAmount] = React.useState<number | null>(left);
  const [method, setMethod] = React.useState(methods[0]);
  const [paidAt, setPaidAt] = React.useState(today());
  const [comment, setComment] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setAmount(left), [left]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || amount <= 0) return toast.error(tr('Укажите сумму'));
    setBusy(true);
    try {
      const d = await api<InvoiceDetails>(`/invoices/${inv.id}/payments`, { body: { amount, method, paidAt, comment: comment || undefined } });
      toast.success(d.status === 'paid' ? tr('Оплачено полностью') : tr('Оплата {0} внесена', money(amount)));
      setOpen(false);
      setComment('');
      onChange(d);
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <SectionTitle
        action={
          inv.status !== 'cancelled' &&
          left > 0 &&
          !open && (
            <Button
              size="sm"
              onClick={() => {
                setAmount(left);
                setComment('');
                setOpen(true);
              }}
            >
              <Plus /> {tr('Внести оплату')}
            </Button>
          )
        }
      >
        {tr('Оплаты')}
      </SectionTitle>
      {open && (
        <form onSubmit={submit} className="mb-3 grid gap-3 rounded-xl border border-brand-500/30 bg-primary-soft/30 p-4 sm:grid-cols-2">
          <Field label={tr('Сумма')} hint={tr('Остаток {0}', money(left))}>
            <MoneyInput value={amount} onChange={setAmount} autoFocus />
          </Field>
          <Field label={tr('Способ')}>
            <NativeSelect value={method} onChange={(e) => setMethod(e.target.value)}>
              {methods.map((m) => (
                <option key={m} value={m}>
                  {tr(m)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Дата оплаты')}>
            <Input type="date" value={paidAt} max={today()} onChange={(e) => setPaidAt(e.target.value)} />
          </Field>
          <Field label={tr('Комментарий')} hint={method === 'Kaspi-перевод' ? tr('Имя ученика добавляется автоматически.') : undefined}>
            <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder={tr('Необязательно')} />
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" loading={busy}>
              <CircleDollarSign /> {tr('Сохранить оплату')}
            </Button>
          </div>
        </form>
      )}
      {inv.payments.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-fg-subtle">{tr('Оплат пока нет')}</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {inv.payments.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-success-soft text-success">
                <CircleDollarSign className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="tabular text-sm font-bold text-fg">{money(p.amount)}</div>
                <div className="truncate text-xs text-fg-subtle">
                  {date(p.paidAt)} · {p.method}
                  {p.createdByName ? tr(' · внёс {0}', p.createdByName) : ''}
                  {p.comment ? ` · ${p.comment}` : ''}
                </div>
              </div>
              <DeletePayment id={p.id} onDone={onChange} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DeletePayment({ id, onDone }: { id: string; onDone: (d?: InvoiceDetails) => void }) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <Button variant="ghost" size="icon-sm" aria-label={tr('Удалить оплату')} onClick={() => setOpen(true)}>
        <Trash2 />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title={tr('Удалить оплату?')}
        description={tr('Используйте, если оплату внесли по ошибке. Действие попадёт в журнал.')}
        confirmText={tr('Удалить')}
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            onDone(await api<InvoiceDetails>(`/payments/${id}`, { method: 'DELETE' }));
            setOpen(false);
            toast.success(tr('Оплата удалена'));
          } catch (e) {
            toast.error(errText(e));
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

function RecalcSection({ inv, onChange }: { inv: InvoiceDetails; onChange: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<RecalcReason>('manual');
  const [credit, setCredit] = React.useState(true);
  const [amount, setAmount] = React.useState<number | null>(null);
  const [comment, setComment] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const lessonPrice = async () => {
    try {
      const r = await api<{ price: number; lessons: number }>('/recalculations/lesson-price', { query: { contractId: inv.contractId } });
      setAmount(r.price);
      toast.message(tr('Цена занятия: {0} ({1} в месяце)', money(r.price), r.lessons));
    } catch (e) {
      toast.error(errText(e));
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount) return toast.error(tr('Укажите сумму'));
    setBusy(true);
    try {
      await api('/recalculations', { body: { invoiceId: inv.id, reason, amount: credit ? -amount : amount, comment: comment || undefined } });
      toast.success(tr('Перерасчёт применён'));
      setOpen(false);
      setAmount(null);
      setComment('');
      onChange();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <SectionTitle
        action={
          !open && (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              <Calculator /> {tr('Перерасчёт')}
            </Button>
          )
        }
      >
        {tr('Перерасчёты')}
      </SectionTitle>
      {open && (
        <form onSubmit={submit} className="mb-3 grid gap-3 rounded-xl border border-line bg-surface-2/50 p-4 sm:grid-cols-2">
          <Field label={tr('Причина')}>
            <NativeSelect value={reason} onChange={(e) => setReason(e.target.value as RecalcReason)}>
              {(Object.keys(RECALC_REASON) as RecalcReason[]).map((r) => (
                <option key={r} value={r}>
                  {RECALC_REASON[r]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Направление')}>
            <NativeSelect value={credit ? 'credit' : 'debit'} onChange={(e) => setCredit(e.target.value === 'credit')}>
              <option value="credit">{tr('Уменьшить сумму (зачёт)')}</option>
              <option value="debit">{tr('Увеличить сумму (доплата)')}</option>
            </NativeSelect>
          </Field>
          <Field label={tr('Сумма')}>
            <div className="flex gap-2">
              <MoneyInput value={amount} onChange={setAmount} className="flex-1" />
              <Button type="button" variant="secondary" onClick={lessonPrice}>
                {tr('= 1 занятие')}
              </Button>
            </div>
          </Field>
          <Field label={tr('Комментарий')}>
            <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder={tr('Например: болел 12–14 числа')} />
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" loading={busy}>
              {tr('Применить')}
            </Button>
          </div>
        </form>
      )}
      {inv.recalcs.length === 0 ? (
        <p className="text-sm text-fg-subtle">{tr('Зачёты за пропуски и отмены прошлого месяца появляются здесь автоматически.')}</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {inv.recalcs.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                  {RECALC_REASON[r.reason]}
                  {r.auto && (
                    <Badge size="sm" tone="info">
                      {tr('авто')}
                    </Badge>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-fg-subtle">
                  {r.formula}
                  {r.comment ? ` · ${r.comment}` : ''}
                </div>
              </div>
              <span className={`tabular shrink-0 text-sm font-bold ${r.amount < 0 ? 'text-success' : 'text-fg'}`}>{money(r.amount, { sign: true })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const REMINDER_KIND = { auto: tr('Авто'), overdue: tr('Просрочка'), manual: tr('Вручную') } as const;
const REMINDER_STATUS = {
  pending: { label: tr('Запланировано'), tone: 'info' },
  sent: { label: tr('Отправлено'), tone: 'success' },
  cancelled: { label: tr('Отменено'), tone: 'neutral' },
} as const;

function RemindersSection({ inv, onChange }: { inv: InvoiceDetails; onChange: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [when, setWhen] = React.useState(() => {
    const d = new Date(Date.now() + 86_400_000);
    d.setHours(10, 0, 0, 0);
    return `${d.toLocaleDateString('sv-SE')}T10:00`;
  });
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const canRemind = inv.status !== 'paid' && inv.status !== 'cancelled';

  const submit = async (now: boolean) => {
    setBusy(true);
    try {
      await api('/payment-reminders', {
        body: { invoiceId: inv.id, remindAt: now ? new Date().toISOString() : new Date(when).toISOString(), text: text || undefined },
      });
      toast.success(now ? tr('Напоминание отправлено родителю') : tr('Напоминание запланировано'));
      setOpen(false);
      setText('');
      onChange();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <SectionTitle
        action={
          canRemind && (
            <div className="flex gap-2">
              <Button size="sm" variant="soft" loading={busy && !open} onClick={() => submit(true)}>
                <BellRing /> {tr('Напомнить сейчас')}
              </Button>
              {!open && (
                <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={tr('Запланировать напоминание')}>
                  <BellPlus />
                </Button>
              )}
            </div>
          )
        }
      >
        {tr('Напоминания')}
      </SectionTitle>
      {open && (
        <div className="mb-3 grid gap-3 rounded-xl border border-line bg-surface-2/50 p-4 sm:grid-cols-[200px_1fr]">
          <Field label={tr('Когда')}>
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
          <Field label={tr('Текст')} hint={tr('Пусто — стандартный текст с суммой и сроком')}>
            <Input value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {tr('Отмена')}
            </Button>
            <Button loading={busy} onClick={() => submit(false)}>
              {tr('Запланировать')}
            </Button>
          </div>
        </div>
      )}
      {inv.reminders.length === 0 ? (
        <p className="text-sm text-fg-subtle">{tr('Напоминаний нет.')}</p>
      ) : (
        <ul className="grid gap-1.5">
          {inv.reminders.map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-lg px-1 py-1.5 text-sm">
              <Clock className="size-4 shrink-0 text-fg-subtle" />
              <span className="tabular w-36 shrink-0 text-fg">{dateTime(r.remindAt)}</span>
              <span className="min-w-0 flex-1 truncate text-fg-subtle">{r.text ?? REMINDER_KIND[r.kind]}</span>
              <Badge size="sm" tone={REMINDER_STATUS[r.status].tone}>
                {REMINDER_STATUS[r.status].label}
              </Badge>
              {r.status === 'pending' && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tr('Отменить напоминание')}
                  onClick={async () => {
                    await api(`/payment-reminders/${r.id}`, { method: 'DELETE' }).catch((e) => toast.error(errText(e)));
                    onChange();
                  }}
                >
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
