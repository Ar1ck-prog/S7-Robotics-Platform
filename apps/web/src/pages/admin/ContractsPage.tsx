import { KzContract } from './KzContract';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgePercent,
  CalendarPlus,
  CheckCircle2,
  Download,
  FilePen,
  FileSignature,
  FileText,
  FileUp,
  Pencil,
  Plus,
  ScrollText,
  Star,
  Tags,
  Trash2,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { InvoiceDialog } from '@/components/finance/InvoiceDialog';
import { InvoiceStatusBadge, MoneyInput } from '@/components/finance/shared';
import { AiContractTools } from '@/components/ai/AiContractTools';
import { Button } from '@/components/ui/button';
import {
  EmptyState,
  ErrorState,
  KeyValue,
  PageHeader,
  SectionTitle,
  Segmented,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Td,
  Th,
  Tr,
} from '@/components/ui/data';
import { Field, Input, NativeSelect, SearchInput, Switch, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { api, ApiError, download, type Page, uploadWithProgress } from '@/lib/api';
import type { Student } from '@/lib/domain';
import {
  type Contract,
  CONTRACT_STATUS,
  type ContractStatus,
  type ContractTemplate,
  type Discount,
  type DiscountKind,
  type Invoice,
  monthLabel,
  type Tariff,
  TARIFF_TYPE,
  type TariffType,
  useDiscounts,
  useTariffs,
  useTemplates,
} from '@/lib/finance';
import { date, money, phone } from '@/lib/format';
import { useCourses } from '@/lib/queries';
import { tr } from '@/lib/i18n';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Не получилось'));
const today = () => new Date().toLocaleDateString('sv-SE');
const discountLabel = (kind: DiscountKind | null, value: number | null) => (kind === 'percent' ? `−${value}%` : kind === 'amount' ? `−${money(value)}` : '');

export default function ContractsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'contracts';
  return (
    <>
      <PageHeader title={tr('Договоры и тарифы')} description={tr('Прайс-лист, скидки, шаблоны договоров и сами договоры с семьями.')} />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'contracts' ? {} : { tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="contracts">
            <FileSignature /> {tr('Договоры')}
          </TabsTrigger>
          <TabsTrigger value="tariffs">
            <Tags /> {tr('Тарифы')}
          </TabsTrigger>
          <TabsTrigger value="discounts">
            <BadgePercent /> {tr('Скидки')}
          </TabsTrigger>
          <TabsTrigger value="templates">
            <ScrollText /> {tr('Шаблоны')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="contracts">
          <ContractsTab />
        </TabsContent>
        <TabsContent value="tariffs">
          <TariffsTab />
        </TabsContent>
        <TabsContent value="discounts">
          <DiscountsTab />
        </TabsContent>
        <TabsContent value="templates">
          <TemplatesTab />
        </TabsContent>
      </Tabs>
    </>
  );
}

/* ====================== contracts ====================== */

function ContractsTab() {
  const [params, setParams] = useSearchParams();
  const openId = params.get('contract');
  const [status, setStatus] = React.useState<ContractStatus | 'all'>('active');
  const [q, setQ] = React.useState('');
  const dq = React.useDeferredValue(q);
  const [creating, setCreating] = React.useState(false);
  const list = useQuery({
    queryKey: ['contracts', status, dq],
    queryFn: () => api<Contract[]>('/contracts', { query: { status: status === 'all' ? undefined : status, q: dq || undefined } }),
  });
  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('contract', id);
    else next.delete('contract');
    setParams(next, { replace: true });
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: tr('Действуют') },
            { value: 'draft', label: tr('Черновики') },
            { value: 'expired', label: tr('Истекли') },
            { value: 'terminated', label: tr('Расторгнуты') },
            { value: 'all', label: tr('Все') },
          ]}
        />
        <div className="flex gap-2">
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Номер, ребёнок, родитель')} className="flex-1 lg:w-64" />
          <Button onClick={() => setCreating(true)}>
            <Plus /> {tr('Договор')}
          </Button>
        </div>
      </div>
      {list.isLoading ? (
        <div className="grid gap-2 p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data?.length ? (
        <EmptyState
          icon={<FileSignature />}
          title={q ? tr('Ничего не найдено') : tr('Договоров нет')}
          description={tr('Договор связывает ребёнка, родителя и тариф. После активации начисления создаются сами.')}
          action={
            <Button onClick={() => setCreating(true)}>
              <Plus /> {tr('Новый договор')}
            </Button>
          }
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{tr('Договор')}</Th>
              <Th>{tr('Ребёнок')}</Th>
              <Th className="hidden md:table-cell">{tr('Родитель')}</Th>
              <Th className="hidden lg:table-cell">{tr('Тариф')}</Th>
              <Th className="hidden lg:table-cell">{tr('Срок')}</Th>
              <Th className="text-right">{tr('Долг')}</Th>
              <Th>{tr('Статус')}</Th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((c) => (
              <Tr key={c.id} onClick={() => open(c.id)}>
                <Td className="tabular whitespace-nowrap font-semibold text-fg">{c.number}</Td>
                <Td>
                  <div className="font-semibold text-fg">{c.studentName}</div>
                  <div className="text-xs text-fg-subtle">{c.groupName ?? tr('без группы')}</div>
                </Td>
                <Td className="hidden text-fg-muted md:table-cell">{c.parentName}</Td>
                <Td className="hidden lg:table-cell">
                  <div className="max-w-[240px] truncate text-fg-muted">{c.tariffName}</div>
                  {c.discountName && (
                    <div className="text-xs font-semibold text-success">
                      {discountLabel(c.discountKind, c.discountValue)} · {c.discountName}
                    </div>
                  )}
                </Td>
                <Td className="tabular hidden whitespace-nowrap text-fg-muted lg:table-cell">
                  {date(c.startDate, 'dd.MM.yy')} — {c.endDate ? date(c.endDate, 'dd.MM.yy') : '∞'}
                </Td>
                <Td className={`tabular text-right font-bold ${c.debt > 0 ? 'text-danger' : 'text-fg-subtle'}`}>{c.debt > 0 ? money(c.debt) : '—'}</Td>
                <Td>
                  <Badge size="sm" tone={CONTRACT_STATUS[c.status].tone} dot>
                    {CONTRACT_STATUS[c.status].label}
                  </Badge>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      <ContractDialog id={openId} onOpenChange={(o) => !o && open(null)} />
      <NewContractDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(c) => {
          setCreating(false);
          open(c.id);
        }}
      />
    </Card>
  );
}

function ContractDialog({ id, onOpenChange }: { id: string | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const c = useQuery({ queryKey: ['contract', id], queryFn: () => api<Contract>(`/contracts/${id}`), enabled: !!id });
  const invoices = useQuery({
    queryKey: ['invoices', 'student', c.data?.studentId],
    queryFn: () => api<{ items: Invoice[] }>('/invoices', { query: { studentId: c.data!.studentId } }),
    enabled: !!c.data,
  });
  const [invoiceId, setInvoiceId] = React.useState<string | null>(null);
  const [action, setAction] = React.useState<null | 'activate' | 'terminate' | 'prolong' | 'delete'>(null);
  const [busy, setBusy] = React.useState(false);
  const [endDate, setEndDate] = React.useState('');
  const [reason, setReason] = React.useState('');
  const fileRef = React.useRef<HTMLInputElement>(null);

  const done = (data: Contract | null, msg: string) => {
    toast.success(msg);
    if (data) qc.setQueryData(['contract', id], data);
    qc.invalidateQueries({ queryKey: ['contracts'] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
    setAction(null);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const k = c.data;
  const own = (invoices.data?.items ?? []).filter((i) => i.contractId === id).sort((a, b) => b.period.localeCompare(a.period));

  return (
    <Dialog open={!!id} onOpenChange={onOpenChange}>
      <DialogContent size="lg" title={k ? tr('Договор {0}', k.number) : tr('Договор')} description={k ? `${k.studentName} · ${k.parentName}` : undefined}>
        {c.isLoading ? (
          <Skeleton className="h-60" />
        ) : c.error ? (
          <ErrorState error={c.error} />
        ) : k ? (
          <div className="grid gap-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={CONTRACT_STATUS[k.status].tone} dot>
                {CONTRACT_STATUS[k.status].label}
              </Badge>
              {k.hasScan && (
                <Badge tone="success">
                  <CheckCircle2 /> {tr('Подписан')} {k.signedAt ? date(k.signedAt, 'dd.MM.yyyy') : ''}
                </Badge>
              )}
              {k.debt > 0 && (
                <Badge tone="danger">
                  {tr('Долг')} {money(k.debt)}
                </Badge>
              )}
            </div>

            <div className="grid gap-x-8 sm:grid-cols-2">
              <div className="divide-y divide-line">
                <KeyValue label={tr('Ребёнок')}>{k.studentName}</KeyValue>
                <KeyValue label={tr('Родитель')}>{k.parentName}</KeyValue>
                <KeyValue label={tr('Телефон')}>{phone(k.parentPhone)}</KeyValue>
                <KeyValue label={tr('Группа')}>{k.groupName ?? '—'}</KeyValue>
              </div>
              <div className="divide-y divide-line">
                <KeyValue label={tr('Тариф')}>{k.tariffName}</KeyValue>
                <KeyValue label={tr('Цена')}>{money(k.tariffPrice)}</KeyValue>
                <KeyValue label={tr('Скидка')}>{k.discountName ? `${k.discountName} ${discountLabel(k.discountKind, k.discountValue)}` : tr('нет')}</KeyValue>
                <KeyValue label={tr('Срок')}>
                  {date(k.startDate)} — {k.endDate ? date(k.endDate) : tr('бессрочно')}
                </KeyValue>
              </div>
            </div>
            {k.terminationReason && (
              <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
                {tr('Причина расторжения:')} {k.terminationReason}
              </p>
            )}
            {k.notes && <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-fg-muted">{k.notes}</p>}

            <div className="flex flex-wrap gap-2">
              <KzContract contract={k} />
              {k.status === 'draft' && (
                <Button onClick={() => setAction('activate')}>
                  <CheckCircle2 /> {tr('Активировать')}
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => run(() => download(`/contracts/${k.id}/pdf`, tr('Договор {0}.pdf', k.number)))}
                loading={busy && !action}
              >
                <Download /> PDF
              </Button>
              {k.hasScan ? (
                <Button variant="secondary" onClick={() => run(() => download(`/contracts/${k.id}/scan-file`, tr('Скан {0}', k.number)))}>
                  <FileText /> {tr('Скан')}
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => fileRef.current?.click()}>
                <FileUp /> {k.hasScan ? tr('Заменить скан') : tr('Загрузить скан')}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const form = new FormData();
                  form.append('file', f);
                  run(async () => done(await uploadWithProgress<Contract>(`/contracts/${k.id}/scan`, form), tr('Скан загружен, договор отмечен подписанным')));
                }}
              />
              {(k.status === 'active' || k.status === 'expired') && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setEndDate(k.endDate ? `${Number(k.endDate.slice(0, 4)) + 1}${k.endDate.slice(4)}` : '');
                    setAction('prolong');
                  }}
                >
                  <CalendarPlus /> {tr('Продлить')}
                </Button>
              )}
              {(k.status === 'active' || k.status === 'draft') && (
                <Button variant="danger-soft" onClick={() => setAction(k.status === 'draft' ? 'delete' : 'terminate')}>
                  {k.status === 'draft' ? <Trash2 /> : <XCircle />} {k.status === 'draft' ? tr('Удалить') : tr('Расторгнуть')}
                </Button>
              )}
            </div>

            {action === 'prolong' && (
              <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface-2/50 p-4">
                <Field label={tr('Новая дата окончания')} className="flex-1">
                  <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                </Field>
                <Button variant="ghost" onClick={() => setAction(null)}>
                  {tr('Отмена')}
                </Button>
                <Button
                  loading={busy}
                  disabled={!endDate}
                  onClick={() => run(async () => done(await api<Contract>(`/contracts/${k.id}/prolong`, { body: { endDate } }), tr('Договор продлён')))}
                >
                  {tr('Продлить')}
                </Button>
              </div>
            )}
            {action === 'terminate' && (
              <div className="grid gap-3 rounded-xl border border-danger/30 bg-danger-soft/40 p-4 sm:grid-cols-[180px_1fr]">
                <Field label={tr('Дата')}>
                  <Input type="date" value={endDate || today()} onChange={(e) => setEndDate(e.target.value)} />
                </Field>
                <Field label={tr('Причина')}>
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Переезд, смена кружка…')} />
                </Field>
                <div className="flex justify-end gap-2 sm:col-span-2">
                  <Button variant="ghost" onClick={() => setAction(null)}>
                    {tr('Отмена')}
                  </Button>
                  <Button
                    variant="danger"
                    loading={busy}
                    onClick={() =>
                      run(async () =>
                        done(
                          await api<Contract>(`/contracts/${k.id}/terminate`, { body: { date: endDate || today(), reason: reason || undefined } }),
                          tr('Договор расторгнут'),
                        ),
                      )
                    }
                  >
                    {tr('Расторгнуть')}
                  </Button>
                </div>
              </div>
            )}

            <section>
              <SectionTitle>{tr('Начисления по договору')}</SectionTitle>
              {invoices.isLoading ? (
                <Skeleton className="h-20" />
              ) : own.length === 0 ? (
                <p className="text-sm text-fg-subtle">{tr('Начислений пока нет — они появятся после активации.')}</p>
              ) : (
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {own.map((i) => (
                    <li key={i.id}>
                      <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60" onClick={() => setInvoiceId(i.id)}>
                        <span className="flex-1 font-semibold text-fg">{monthLabel(i.period)}</span>
                        <span className="tabular text-sm font-bold text-fg">{money(i.amount)}</span>
                        <InvoiceStatusBadge status={i.status} size="sm" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <ConfirmDialog
              open={action === 'activate'}
              onOpenChange={(o) => !o && setAction(null)}
              title={tr('Активировать договор?')}
              description={tr('Сразу будет создано начисление за текущий месяц, родитель получит уведомление и договор в личном кабинете.')}
              confirmText={tr('Активировать')}
              loading={busy}
              onConfirm={() => run(async () => done(await api<Contract>(`/contracts/${k.id}/activate`, { method: 'POST' }), tr('Договор активирован')))}
            />
            <ConfirmDialog
              open={action === 'delete'}
              onOpenChange={(o) => !o && setAction(null)}
              tone="danger"
              title={tr('Удалить черновик?')}
              confirmText={tr('Удалить')}
              loading={busy}
              onConfirm={() =>
                run(async () => {
                  await api(`/contracts/${k.id}`, { method: 'DELETE' });
                  done(null, tr('Черновик удалён'));
                  onOpenChange(false);
                })
              }
            />
            <InvoiceDialog id={invoiceId} onOpenChange={(o) => !o && setInvoiceId(null)} />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function NewContractDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (c: Contract) => void }) {
  const tariffs = useTariffs();
  const discounts = useDiscounts();
  const templates = useTemplates();
  const qc = useQueryClient();
  const [q, setQ] = React.useState('');
  const dq = React.useDeferredValue(q);
  const [student, setStudent] = React.useState<Student | null>(null);
  const [f, setF] = React.useState({
    parentId: '',
    tariffId: '',
    discountId: '',
    templateId: '',
    startDate: today(),
    endDate: '',
    paymentDay: '',
    notes: '',
    activate: true,
  });
  const [busy, setBusy] = React.useState(false);
  const students = useQuery({
    queryKey: ['students', 'pick', dq],
    queryFn: () => api<Page<Student>>('/students', { query: { q: dq, pageSize: 8 } }),
    enabled: open && !student,
  });
  React.useEffect(() => {
    if (!open) {
      setStudent(null);
      setQ('');
    }
  }, [open]);
  const pick = (s: Student) => {
    setStudent(s);
    const course = s.enrollments.find((e) => !e.endDate)?.group.course.id;
    const tariff = tariffs.data?.find((t) => t.isActive && t.courseId === course);
    const year = Number(today().slice(0, 4)) + (Number(today().slice(5, 7)) >= 6 ? 1 : 0);
    setF((x) => ({
      ...x,
      parentId: (s.parents.find((p) => p.isPrimary) ?? s.parents[0])?.parentId ?? '',
      tariffId: tariff?.id ?? '',
      endDate: `${year}-05-31`,
    }));
  };
  const activeTariffs = (tariffs.data ?? []).filter((t) => t.isActive);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student || !f.parentId || !f.tariffId) return toast.error(tr('Выберите ребёнка, родителя и тариф'));
    setBusy(true);
    try {
      const c = await api<Contract>('/contracts', {
        body: {
          studentId: student.id,
          parentId: f.parentId,
          tariffId: f.tariffId,
          discountId: f.discountId || null,
          templateId: f.templateId || null,
          startDate: f.startDate,
          endDate: f.endDate || null,
          paymentDay: f.paymentDay ? Number(f.paymentDay) : null,
          notes: f.notes || null,
          activate: f.activate,
        },
      });
      toast.success(f.activate ? tr('Договор {0} активирован', c.number) : tr('Черновик {0} создан', c.number));
      qc.invalidateQueries({ queryKey: ['contracts'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      onCreated(c);
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        title={tr('Новый договор')}
        description={tr('Номер присвоится автоматически, PDF соберётся из шаблона.')}
        footer={
          student && (
            <>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                {tr('Отмена')}
              </Button>
              <Button type="submit" form="new-contract" loading={busy}>
                <FileSignature /> {f.activate ? tr('Создать и активировать') : tr('Сохранить черновик')}
              </Button>
            </>
          )
        }
      >
        {!student ? (
          <div className="grid gap-3">
            <SearchInput autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Найдите ребёнка по имени')} />
            {students.isLoading ? (
              <Skeleton className="h-40" />
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {(students.data?.items ?? []).map((s) => (
                  <li key={s.id}>
                    <button className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2/60" onClick={() => pick(s)}>
                      <div className="min-w-0">
                        <div className="font-semibold text-fg">{s.fullName}</div>
                        <div className="truncate text-xs text-fg-subtle">
                          {s.enrollments.find((e) => !e.endDate)?.group.name ?? tr('без группы')} · {s.parents.map((p) => p.parent.fullName).join(', ')}
                        </div>
                      </div>
                      <Plus className="size-4 text-fg-subtle" />
                    </button>
                  </li>
                ))}
                {students.data?.items.length === 0 && <li className="px-4 py-6 text-center text-sm text-fg-subtle">{tr('Никого не нашли')}</li>}
              </ul>
            )}
          </div>
        ) : (
          <form id="new-contract" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-primary-soft/50 px-4 py-3 sm:col-span-2">
              <div>
                <div className="font-bold text-fg">{student.fullName}</div>
                <div className="text-xs text-fg-subtle">{student.enrollments.find((e) => !e.endDate)?.group.name ?? tr('без группы')}</div>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setStudent(null)}>
                {tr('Сменить')}
              </Button>
            </div>
            <Field label={tr('Родитель (подписывает договор)')} required>
              <NativeSelect value={f.parentId} onChange={(e) => set('parentId', e.target.value)}>
                {student.parents.map((p) => (
                  <option key={p.parentId} value={p.parentId}>
                    {p.parent.fullName}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Тариф')} required>
              <NativeSelect value={f.tariffId} onChange={(e) => set('tariffId', e.target.value)}>
                <option value="">{tr('Выберите тариф')}</option>
                {activeTariffs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {money(t.price)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Скидка')}>
              <NativeSelect value={f.discountId} onChange={(e) => set('discountId', e.target.value)}>
                <option value="">{tr('Без скидки')}</option>
                {(discounts.data ?? [])
                  .filter((d) => d.isActive)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} {discountLabel(d.kind, d.value)}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Шаблон')}>
              <NativeSelect value={f.templateId} onChange={(e) => set('templateId', e.target.value)}>
                <option value="">{tr('По умолчанию')}</option>
                {(templates.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Начало')} required>
              <Input type="date" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
            </Field>
            <Field label={tr('Окончание')} hint={tr('Пусто — бессрочно')}>
              <Input type="date" value={f.endDate} onChange={(e) => set('endDate', e.target.value)} />
            </Field>
            <Field label={tr('День оплаты')} hint={tr('Пусто — из настроек центра')}>
              <Input type="number" min={1} max={31} value={f.paymentDay} onChange={(e) => set('paymentDay', e.target.value)} />
            </Field>
            <Field label={tr('Заметка')}>
              <Input value={f.notes} onChange={(e) => set('notes', e.target.value)} />
            </Field>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 sm:col-span-2">
              <span>
                <span className="block text-sm font-semibold text-fg">{tr('Сразу активировать')}</span>
                <span className="block text-xs text-fg-subtle">{tr('Создаст начисление за текущий месяц и покажет договор родителю')}</span>
              </span>
              <Switch checked={f.activate} onCheckedChange={(v) => set('activate', v)} />
            </label>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ====================== tariffs ====================== */

function TariffsTab() {
  const tariffs = useTariffs();
  const [edit, setEdit] = React.useState<Tariff | 'new' | null>(null);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">{tr('Цены живут только здесь. Новая цена не меняет уже выставленные начисления.')}</p>
        <Button onClick={() => setEdit('new')}>
          <Plus /> {tr('Тариф')}
        </Button>
      </div>
      {tariffs.isLoading ? (
        <Skeleton className="h-40" />
      ) : !tariffs.data?.length ? (
        <Card>
          <EmptyState icon={<Tags />} title={tr('Тарифов пока нет')} action={<Button onClick={() => setEdit('new')}>{tr('Добавить тариф')}</Button>} />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {tariffs.data.map((t) => (
            <Card key={t.id} className={`group relative p-5 transition-shadow hover:shadow-pop ${t.isActive ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{t.courseName ?? tr('Любой курс')}</div>
                  <h3 className="mt-1 font-bold leading-snug text-fg">{t.name}</h3>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={tr('Изменить')} onClick={() => setEdit(t)}>
                  <Pencil />
                </Button>
              </div>
              <div className="tabular mt-4 text-[28px] font-extrabold tracking-tight text-fg">{money(t.price)}</div>
              <div className="text-sm text-fg-subtle">
                {TARIFF_TYPE[t.type]}
                {t.type !== 'per_lesson' && tr(' · {0} зан.', t.lessonsPerPeriod)}
              </div>
              {t.description && <p className="mt-3 text-sm text-fg-muted">{t.description}</p>}
              <div className="mt-4 flex items-center gap-2">
                <Badge size="sm" tone={t.isActive ? 'success' : 'neutral'}>
                  {t.isActive ? tr('Активен') : tr('Выключен')}
                </Badge>
                <Badge size="sm" tone="outline">
                  {t.contracts} {tr('договоров')}
                </Badge>
              </div>
            </Card>
          ))}
        </div>
      )}
      <TariffDialog value={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function TariffDialog({ value, onClose }: { value: Tariff | 'new' | null; onClose: () => void }) {
  const courses = useCourses();
  const qc = useQueryClient();
  const t = value && value !== 'new' ? value : null;
  const [f, setF] = React.useState({
    name: '',
    courseId: '',
    type: 'monthly' as TariffType,
    price: null as number | null,
    lessonsPerPeriod: '8',
    description: '',
    isActive: true,
  });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!value) return;
    setF(
      t
        ? {
            name: t.name,
            courseId: t.courseId ?? '',
            type: t.type,
            price: t.price,
            lessonsPerPeriod: String(t.lessonsPerPeriod),
            description: t.description ?? '',
            isActive: t.isActive,
          }
        : { name: '', courseId: '', type: 'monthly', price: null, lessonsPerPeriod: '8', description: '', isActive: true },
    );
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.price === null) return toast.error(tr('Укажите цену'));
    setBusy(true);
    try {
      const body = { ...f, courseId: f.courseId || null, lessonsPerPeriod: Number(f.lessonsPerPeriod) || 1, description: f.description || null };
      await api(t ? `/tariffs/${t.id}` : '/tariffs', { method: t ? 'PATCH' : 'POST', body });
      toast.success(tr('Тариф сохранён'));
      qc.invalidateQueries({ queryKey: ['tariffs'] });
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
        title={t ? tr('Тариф') : tr('Новый тариф')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" form="tariff-form" loading={busy}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <form id="tariff-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Название')} required className="sm:col-span-2">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required placeholder={tr('LEGO A · 8 занятий в месяц')} />
          </Field>
          <Field label={tr('Курс')}>
            <NativeSelect value={f.courseId} onChange={(e) => setF({ ...f, courseId: e.target.value })}>
              <option value="">{tr('Любой')}</option>
              {(courses.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Тип')}>
            <NativeSelect value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as TariffType })}>
              {(Object.keys(TARIFF_TYPE) as TariffType[]).map((k) => (
                <option key={k} value={k}>
                  {TARIFF_TYPE[k]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={f.type === 'per_lesson' ? tr('Цена занятия') : tr('Цена')} required>
            <MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} />
          </Field>
          <Field label={f.type === 'package' ? tr('Занятий в пакете') : tr('Занятий в месяц')} hint={tr('Если расписание ещё не создано')}>
            <Input type="number" min={1} max={100} value={f.lessonsPerPeriod} onChange={(e) => setF({ ...f, lessonsPerPeriod: e.target.value })} />
          </Field>
          <Field label={tr('Описание')} className="sm:col-span-2">
            <Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          <label className="flex items-center justify-between rounded-xl border border-line px-4 py-3 sm:col-span-2">
            <span className="text-sm font-semibold text-fg">{tr('Доступен для новых договоров')}</span>
            <Switch checked={f.isActive} onCheckedChange={(v) => setF({ ...f, isActive: v })} />
          </label>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ====================== discounts ====================== */

const DISCOUNT_REASON: Record<string, string> = {
  sibling: tr('Брат/сестра'),
  large_family: tr('Многодетная семья'),
  individual: tr('Индивидуальная'),
  promo: tr('Акция'),
  other: tr('Другое'),
};

function DiscountsTab() {
  const discounts = useDiscounts();
  const [edit, setEdit] = React.useState<Discount | 'new' | null>(null);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">{tr('Скидка применяется к абонементу в каждом начислении по договору.')}</p>
        <Button onClick={() => setEdit('new')}>
          <Plus /> {tr('Скидка')}
        </Button>
      </div>
      {discounts.isLoading ? (
        <Skeleton className="h-40" />
      ) : !discounts.data?.length ? (
        <Card>
          <EmptyState icon={<BadgePercent />} title={tr('Скидок пока нет')} action={<Button onClick={() => setEdit('new')}>{tr('Добавить скидку')}</Button>} />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {discounts.data.map((d) => (
            <Card key={d.id} className={`flex items-center gap-4 p-5 ${d.isActive ? '' : 'opacity-60'}`}>
              <div className="tabular grid size-14 shrink-0 place-items-center rounded-2xl bg-success-soft text-lg font-extrabold text-success">
                {d.kind === 'percent' ? `${d.value}%` : '₸'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold text-fg">{d.name}</div>
                <div className="text-sm text-fg-subtle">
                  {d.kind === 'amount' ? `${money(d.value)} · ` : ''}
                  {DISCOUNT_REASON[d.reason] ?? d.reason} · {d.contracts} {tr('дог.')}
                </div>
                {d.validTo && (
                  <div className="text-xs text-fg-subtle">
                    {tr('до')} {date(d.validTo)}
                  </div>
                )}
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={tr('Изменить')} onClick={() => setEdit(d)}>
                <Pencil />
              </Button>
            </Card>
          ))}
        </div>
      )}
      <DiscountDialog value={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function DiscountDialog({ value, onClose }: { value: Discount | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const d = value && value !== 'new' ? value : null;
  const [f, setF] = React.useState({
    name: '',
    kind: 'percent' as DiscountKind,
    percent: '10',
    amount: null as number | null,
    reason: 'other',
    validTo: '',
    isActive: true,
  });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!value) return;
    setF(
      d
        ? {
            name: d.name,
            kind: d.kind,
            percent: d.kind === 'percent' ? String(d.value) : '10',
            amount: d.kind === 'amount' ? d.value : null,
            reason: d.reason,
            validTo: d.validTo ?? '',
            isActive: d.isActive,
          }
        : { name: '', kind: 'percent', percent: '10', amount: null, reason: 'other', validTo: '', isActive: true },
    );
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = f.kind === 'percent' ? Number(f.percent) : f.amount;
    if (v === null || Number.isNaN(v)) return toast.error(tr('Укажите размер скидки'));
    setBusy(true);
    try {
      await api(d ? `/discounts/${d.id}` : '/discounts', {
        method: d ? 'PATCH' : 'POST',
        body: { name: f.name, kind: f.kind, value: v, reason: f.reason, validTo: f.validTo || null, isActive: f.isActive },
      });
      toast.success(tr('Скидка сохранена'));
      qc.invalidateQueries({ queryKey: ['discounts'] });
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
        title={d ? tr('Скидка') : tr('Новая скидка')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" form="discount-form" loading={busy}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <form id="discount-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Название')} required className="sm:col-span-2">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
          <Field label={tr('Вид')}>
            <Segmented
              value={f.kind}
              onChange={(k) => setF({ ...f, kind: k })}
              options={[
                { value: 'percent', label: tr('Процент') },
                { value: 'amount', label: tr('Сумма') },
              ]}
            />
          </Field>
          <Field label={tr('Размер')}>
            {f.kind === 'percent' ? (
              <Input type="number" min={0} max={100} value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value })} />
            ) : (
              <MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
            )}
          </Field>
          <Field label={tr('Основание')}>
            <NativeSelect value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>
              {Object.entries(DISCOUNT_REASON).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Действует до')} hint={tr('Пусто — бессрочно')}>
            <Input type="date" value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} />
          </Field>
          <label className="flex items-center justify-between rounded-xl border border-line px-4 py-3 sm:col-span-2">
            <span className="text-sm font-semibold text-fg">{tr('Активна')}</span>
            <Switch checked={f.isActive} onCheckedChange={(v) => setF({ ...f, isActive: v })} />
          </label>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ====================== templates ====================== */

const PLACEHOLDERS = [
  'contract.number',
  'contract.date',
  'contract.start',
  'contract.end',
  'parent.full_name',
  'parent.phone',
  'student.full_name',
  'student.birth_date',
  'group.name',
  'tariff.name',
  'tariff.price',
  'tariff.lessons',
  'discount.name',
  'price.final',
  'payment.day',
  'center.legal_name',
  'center.bin',
  'center.bank',
  'center.iban',
  'center.address',
  'center.phone',
];

function TemplatesTab() {
  const templates = useTemplates();
  const [edit, setEdit] = React.useState<ContractTemplate | 'new' | null>(null);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">{tr('Текст договора с подстановками. Строки с «# » — заголовки.')}</p>
        <Button onClick={() => setEdit('new')}>
          <Plus /> {tr('Шаблон')}
        </Button>
      </div>
      {templates.isLoading ? (
        <Skeleton className="h-32" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {(templates.data ?? []).map((t) => (
            <Card key={t.id} className="flex items-start gap-4 p-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
                <FilePen className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-bold text-fg">
                  {t.name}
                  {t.isDefault && (
                    <Badge size="sm" tone="brand">
                      <Star /> {tr('по умолчанию')}
                    </Badge>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-fg-subtle">{t.body.replace(/[#{}]/g, '').slice(0, 160)}</p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={tr('Изменить')} onClick={() => setEdit(t)}>
                <Pencil />
              </Button>
            </Card>
          ))}
        </div>
      )}
      <TemplateDialog value={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function TemplateDialog({ value, onClose }: { value: ContractTemplate | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const t = value && value !== 'new' ? value : null;
  const [f, setF] = React.useState({ name: '', body: '', isDefault: false });
  const [busy, setBusy] = React.useState(false);
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => {
    if (value)
      setF(t ? { name: t.name, body: t.body, isDefault: t.isDefault } : { name: '', body: tr('# ДОГОВОР № {{contract.number}}\n\n'), isDefault: false });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const insert = (p: string) => {
    const el = ref.current;
    const token = `{{${p}}}`;
    if (!el) return setF((x) => ({ ...x, body: x.body + token }));
    const { selectionStart: s, selectionEnd: e } = el;
    setF((x) => ({ ...x, body: x.body.slice(0, s) + token + x.body.slice(e) }));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + token.length, s + token.length);
    });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(t ? `/contract-templates/${t.id}` : '/contract-templates', { method: t ? 'PATCH' : 'POST', body: f });
      toast.success(tr('Шаблон сохранён'));
      qc.invalidateQueries({ queryKey: ['contract-templates'] });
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
        size="xl"
        title={t ? tr('Шаблон договора') : tr('Новый шаблон')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" form="template-form" loading={busy}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <form id="template-form" onSubmit={submit} className="grid gap-4 lg:grid-cols-[1fr_220px]">
          <div className="grid gap-4">
            <Field label={tr('Название')} required>
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
            </Field>
            <AiContractTools name={f.name} body={f.body} onApply={(v) => setF((x) => ({ ...x, ...v }))} />
            <Field label={tr('Текст')}>
              <Textarea
                ref={ref}
                rows={18}
                className="font-mono text-[13px] leading-relaxed"
                value={f.body}
                onChange={(e) => setF({ ...f, body: e.target.value })}
              />
            </Field>
            <label className="flex items-center gap-3 text-sm font-semibold text-fg">
              <Switch checked={f.isDefault} onCheckedChange={(v) => setF({ ...f, isDefault: v })} /> {tr('Использовать по умолчанию')}
            </label>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-fg">{tr('Подстановки')}</div>
            <div className="flex flex-wrap gap-1.5 lg:flex-col">
              {PLACEHOLDERS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => insert(p)}
                  className="rounded-md border border-line bg-surface-2/60 px-2 py-1 text-left font-mono text-[11px] text-fg-muted hover:border-brand-500 hover:text-fg"
                >
                  {`{{${p}}}`}
                </button>
              ))}
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
