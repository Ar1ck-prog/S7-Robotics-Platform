import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeftRight, Boxes, Check, History, Package, PackageOpen, Pencil, Plus, Trash2, Wallet, Wrench } from 'lucide-react';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { MoneyInput } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, StatTile, Table, Td, Th, Tr } from '@/components/ui/data';
import { Field, Input, NativeSelect, SearchInput, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card, CardHeader, Progress, Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { useBranchId } from '@/lib/branch';
import { ago, dateTime, money } from '@/lib/format';
import { tr } from '@/lib/i18n';
import {
  CATEGORY_LABEL,
  CONDITION_LABEL,
  CONDITION_TONE,
  type InventoryCategory,
  type InventoryCondition,
  type InventoryItem,
  type InventoryMove,
  type InventoryMoveKind,
  type InventoryReport,
  type InventorySummary,
  itemLabel,
  MOVE_LABEL,
} from '@/lib/inventory';
import { useBranches, useGroups } from '@/lib/queries';
import { cn } from '@/lib/utils';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Не получилось'));
const CATEGORIES = Object.keys(CATEGORY_LABEL) as InventoryCategory[];
const CONDITIONS = Object.keys(CONDITION_LABEL) as InventoryCondition[];

export default function InventoryPage() {
  const branchId = useBranchId();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = React.useState('');
  const [category, setCategory] = React.useState<InventoryCategory | ''>('');
  const [condition, setCondition] = React.useState<InventoryCondition | ''>('');
  const [low, setLow] = React.useState(false);
  const [edit, setEdit] = React.useState<InventoryItem | 'new' | null>(null);

  const summary = useQuery({
    queryKey: ['inventory', 'summary', branchId],
    queryFn: () => api<InventorySummary>('/inventory/summary', { query: { branchId } }),
  });
  const reports = useQuery({ queryKey: ['inventory', 'reports'], queryFn: () => api<InventoryReport[]>('/inventory/reports') });
  const list = useQuery({
    queryKey: ['inventory', 'list', branchId, q, category, condition, low],
    queryFn: () => api<InventoryItem[]>('/inventory', { query: { branchId, q: q.trim(), category, condition, low: low || undefined } }),
    placeholderData: (prev) => prev,
  });

  const openId = params.get('item');
  const setOpenId = (id: string | null) =>
    setParams(
      (p) => {
        if (id) p.set('item', id);
        else p.delete('item');
        return p;
      },
      { replace: true },
    );
  const refresh = () => qc.invalidateQueries({ queryKey: ['inventory'] });

  const s = summary.data;
  const items = list.data ?? [];
  const filtered = !!(q || category || condition || low);

  return (
    <>
      <PageHeader
        title={tr('Инвентарь')}
        description={tr('Наборы, планшеты и запчасти по филиалам: что исправно, что в ремонте и что пора докупить.')}
        actions={
          <Button onClick={() => setEdit('new')} data-testid="inventory-add">
            <Plus /> {tr('Позиция')}
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summary.isLoading || !s ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[104px] rounded-2xl" />)
        ) : (
          <>
            <StatTile label={tr('Исправных наборов')} value={s.kitsOk} icon={<Boxes />} hint={tr('всего единиц: {0}', s.units)} />
            <StatTile label={tr('Нужен ремонт')} value={s.needRepair} icon={<Wrench />} tone={s.needRepair ? 'warning' : 'neutral'} />
            <StatTile
              label={tr('Заканчивается')}
              value={s.low}
              icon={<AlertTriangle />}
              tone={s.low ? 'danger' : 'neutral'}
              hint={s.low ? tr('ниже минимума') : undefined}
            />
            <StatTile label={tr('Стоимость на учёте')} value={money(s.value)} icon={<Wallet />} tone="success" />
          </>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {s && s.coverage.length > 0 && (
          <Card>
            <CardHeader icon={<Package />} title={tr('Хватает ли наборов')} description={tr('Один набор на пару детей в самой большой группе филиала')} />
            <ul className="grid gap-4 px-5 pb-5">
              {s.coverage.map((c) => {
                const pct = c.kitsNeeded ? (c.kitsOk / c.kitsNeeded) * 100 : 100;
                const short = c.kitsNeeded - c.kitsOk;
                return (
                  <li key={c.branchId}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate font-semibold text-fg">{c.branch}</span>
                      <span className="tabular shrink-0 text-fg-muted">
                        {c.kitsOk} / {c.kitsNeeded || '—'}
                      </span>
                    </div>
                    {c.kitsNeeded > 0 ? (
                      <Progress value={pct} tone={pct >= 100 ? 'success' : pct >= 70 ? 'warning' : 'danger'} />
                    ) : (
                      <div className="h-2 rounded-full bg-surface-2" />
                    )}
                    <div className="mt-1 text-xs text-fg-subtle">
                      {c.biggestGroup === 0
                        ? tr('В филиале пока нет групп')
                        : short > 0
                          ? tr('Не хватает {0} — в самой большой группе до {1} детей', short, c.biggestGroup)
                          : tr('Хватает на группу до {0} детей', c.biggestGroup)}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        <Card>
          <CardHeader
            icon={<AlertTriangle />}
            title={tr('Сообщения о поломках')}
            description={tr('Менторы пишут прямо с урока — вы получаете уведомление')}
            action={reports.data?.length ? <Badge tone="warning">{reports.data.length}</Badge> : undefined}
          />
          {reports.isLoading ? (
            <div className="grid gap-2 px-5 pb-5">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : !reports.data?.length ? (
            <div className="flex items-center gap-2 px-5 pb-5 text-sm text-fg-subtle">
              <Check className="size-4 text-success" /> {tr('Открытых сообщений нет')}
            </div>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {reports.data.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-5 py-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpenId(r.itemId)}>
                    <div className="truncate text-sm font-semibold text-fg">{itemLabel({ name: r.itemName, code: r.itemCode })}</div>
                    <div className="mt-0.5 line-clamp-2 text-sm text-fg-muted">{r.comment}</div>
                    <div className="mt-1 text-xs text-fg-subtle">{[r.userName, r.branchName, ago(r.createdAt)].filter(Boolean).join(' · ')}</div>
                  </button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      try {
                        await api(`/inventory/reports/${r.id}/resolve`, { method: 'POST' });
                        toast.success(tr('Отмечено как решённое'));
                        refresh();
                      } catch (e) {
                        toast.error(errText(e));
                      }
                    }}
                  >
                    <Check /> {tr('Решено')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:flex-wrap sm:items-center sm:p-4">
          <SearchInput
            className="sm:w-72"
            placeholder={tr('Название, номер, заметка…')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={tr('Поиск по инвентарю')}
          />
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <NativeSelect value={category} onChange={(e) => setCategory(e.target.value as InventoryCategory | '')} aria-label={tr('Категория')}>
              <option value="">{tr('Все категории')}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect value={condition} onChange={(e) => setCondition(e.target.value as InventoryCondition | '')} aria-label={tr('Состояние')}>
              <option value="">{tr('В работе')}</option>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABEL[c]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button variant={low ? 'soft' : 'ghost'} size="sm" className="h-10 sm:ml-auto" aria-pressed={low} onClick={() => setLow((v) => !v)}>
            <AlertTriangle /> {tr('Только заканчивается')}
          </Button>
        </div>

        {list.isLoading ? (
          <div className="grid gap-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<PackageOpen />}
            title={filtered ? tr('Ничего не найдено') : tr('Склад пока пуст')}
            description={
              filtered ? tr('Попробуйте другие фильтры') : tr('Поставьте на учёт наборы и планшеты — дальше система сама подскажет, чего не хватает.')
            }
            action={!filtered && <Button onClick={() => setEdit('new')}>{tr('Добавить позицию')}</Button>}
          />
        ) : (
          <>
            {/* phones: cards */}
            <ul className="divide-y divide-line md:hidden">
              {items.map((i) => (
                <li key={i.id}>
                  <button className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-2" onClick={() => setOpenId(i.id)}>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-fg">{itemLabel(i)}</div>
                      <div className="mt-0.5 truncate text-xs text-fg-subtle">
                        {[CATEGORY_LABEL[i.category], i.groupName ?? i.branchName].filter(Boolean).join(' · ')}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Badge size="sm" tone={CONDITION_TONE[i.condition]}>
                          {CONDITION_LABEL[i.condition]}
                        </Badge>
                        {i.low && (
                          <Badge size="sm" tone="danger">
                            {tr('Заканчивается')}
                          </Badge>
                        )}
                        {i.openReports > 0 && (
                          <Badge size="sm" tone="warning">
                            {tr('Сообщений: {0}', i.openReports)}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="tabular shrink-0 text-right text-lg font-bold text-fg">
                      {i.quantity}
                      <span className="ml-0.5 text-xs font-medium text-fg-subtle">{tr('шт.')}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            {/* desktop: table */}
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>{tr('Позиция')}</Th>
                    <Th>{tr('Где')}</Th>
                    <Th>{tr('Состояние')}</Th>
                    <Th className="text-right">{tr('Кол-во')}</Th>
                    <Th className="text-right">{tr('Цена')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <Tr key={i.id} onClick={() => setOpenId(i.id)}>
                      <Td>
                        <div className="font-semibold text-fg">{itemLabel(i)}</div>
                        <div className="text-xs text-fg-subtle">{CATEGORY_LABEL[i.category]}</div>
                      </Td>
                      <Td className="text-fg-muted">
                        <div>{i.branchName ?? tr('Без филиала')}</div>
                        {i.groupName && <div className="text-xs text-fg-subtle">{i.groupName}</div>}
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge size="sm" tone={CONDITION_TONE[i.condition]}>
                            {CONDITION_LABEL[i.condition]}
                          </Badge>
                          {i.openReports > 0 && (
                            <Badge size="sm" tone="warning">
                              {tr('Сообщений: {0}', i.openReports)}
                            </Badge>
                          )}
                        </div>
                      </Td>
                      <Td className={cn('tabular text-right font-bold', i.low ? 'text-danger' : 'text-fg')}>
                        {i.quantity}
                        {i.minQuantity !== null && <span className="ml-1 text-xs font-medium text-fg-subtle">/ {tr('мин. {0}', i.minQuantity)}</span>}
                      </Td>
                      <Td className="tabular text-right text-fg-muted">{i.price ? money(i.price) : '—'}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </>
        )}
      </Card>

      <ItemDialog value={edit} onClose={() => setEdit(null)} onSaved={refresh} />
      <ItemDetails
        id={openId}
        onClose={() => setOpenId(null)}
        onEdit={(i) => {
          setOpenId(null);
          setEdit(i);
        }}
        onChanged={refresh}
      />
    </>
  );
}

/* ---------------- Create / edit ---------------- */

function ItemDialog({ value, onClose, onSaved }: { value: InventoryItem | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const item = value && value !== 'new' ? value : null;
  const branchId = useBranchId();
  const branches = useBranches();
  const empty = () => ({
    name: '',
    category: 'kit' as InventoryCategory,
    code: '',
    branchId: branchId || '',
    groupId: '',
    quantity: 1,
    minQuantity: '' as number | '',
    condition: 'ok' as InventoryCondition,
    price: null as number | null,
    notes: '',
  });
  const [f, setF] = React.useState(empty);
  const [busy, setBusy] = React.useState(false);
  const groups = useGroups({ branchId: f.branchId || undefined });
  React.useEffect(() => {
    if (!value) return;
    setF(
      item
        ? {
            name: item.name,
            category: item.category,
            code: item.code ?? '',
            branchId: item.branchId ?? '',
            groupId: item.groupId ?? '',
            quantity: item.quantity,
            minQuantity: item.minQuantity ?? '',
            condition: item.condition,
            price: item.price ?? null,
            notes: item.notes ?? '',
          }
        : empty(),
    );
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof ReturnType<typeof empty>>(k: K, v: ReturnType<typeof empty>[K]) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return toast.error(tr('Укажите название'));
    setBusy(true);
    try {
      const body = {
        name: f.name.trim(),
        category: f.category,
        code: f.code.trim() || null,
        branchId: f.branchId || null,
        groupId: f.groupId || null,
        quantity: Number(f.quantity) || 0,
        minQuantity: f.minQuantity === '' ? null : Number(f.minQuantity),
        condition: f.condition,
        price: f.price,
        notes: f.notes.trim() || null,
      };
      await api(item ? `/inventory/${item.id}` : '/inventory', { method: item ? 'PATCH' : 'POST', body });
      toast.success(item ? tr('Сохранено') : tr('Поставлено на учёт'));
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
        title={item ? tr('Позиция инвентаря') : tr('Новая позиция')}
        description={item ? undefined : tr('Наборы удобно заводить по одному с номером — так видно, какой именно сломался.')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" form="inventory-form" loading={busy}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <form id="inventory-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Название')} required className="sm:col-span-2">
            <Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="LEGO Education WeDo 2.0" autoFocus />
          </Field>
          <Field label={tr('Категория')}>
            <NativeSelect value={f.category} onChange={(e) => set('category', e.target.value as InventoryCategory)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Инвентарный номер')} hint={tr('Наклейка на коробке, например WD-07')}>
            <Input value={f.code} onChange={(e) => set('code', e.target.value)} maxLength={40} />
          </Field>
          <Field label={tr('Филиал')}>
            <NativeSelect value={f.branchId} onChange={(e) => setF((x) => ({ ...x, branchId: e.target.value, groupId: '' }))}>
              <option value="">{tr('Без филиала (склад)')}</option>
              {(branches.data ?? [])
                .filter((b) => b.isActive || b.id === f.branchId)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Закреплено за группой')}>
            <NativeSelect value={f.groupId} onChange={(e) => set('groupId', e.target.value)}>
              <option value="">{tr('Не закреплено')}</option>
              {(groups.data?.items ?? [])
                .filter((g) => g.status !== 'archived' || g.id === f.groupId)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Количество, шт.')}>
            <Input type="number" inputMode="numeric" min={0} value={f.quantity} onChange={(e) => set('quantity', Number(e.target.value))} />
          </Field>
          <Field label={tr('Минимальный остаток')} hint={tr('Ниже — система предупредит')}>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              value={f.minQuantity}
              onChange={(e) => set('minQuantity', e.target.value === '' ? '' : Number(e.target.value))}
            />
          </Field>
          <Field label={tr('Состояние')}>
            <NativeSelect value={f.condition} onChange={(e) => set('condition', e.target.value as InventoryCondition)}>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABEL[c]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Цена за штуку')}>
            <MoneyInput value={f.price} onChange={(v) => set('price', v)} />
          </Field>
          <Field label={tr('Заметки')} className="sm:col-span-2">
            <Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Details: actions and history ---------------- */

const MOVE_KINDS: InventoryMoveKind[] = ['in', 'out', 'count', 'transfer', 'repair', 'fixed', 'write_off'];

function ItemDetails({
  id,
  onClose,
  onEdit,
  onChanged,
}: {
  id: string | null;
  onClose: () => void;
  onEdit: (i: InventoryItem) => void;
  onChanged: () => void;
}) {
  const item = useQuery({ queryKey: ['inventory', 'item', id], queryFn: () => api<InventoryItem>(`/inventory/${id}`), enabled: !!id });
  const moves = useQuery({ queryKey: ['inventory', 'moves', id], queryFn: () => api<InventoryMove[]>(`/inventory/${id}/moves`), enabled: !!id });
  const [move, setMove] = React.useState<InventoryMoveKind | null>(null);
  const [remove, setRemove] = React.useState(false);
  const i = item.data;

  return (
    <>
      <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
        <DialogContent
          size="lg"
          title={i ? itemLabel(i) : tr('Позиция инвентаря')}
          description={i ? [CATEGORY_LABEL[i.category], i.branchName ?? tr('Без филиала'), i.groupName].filter(Boolean).join(' · ') : undefined}
        >
          {item.isLoading ? (
            <Skeleton className="h-40" />
          ) : item.error ? (
            <ErrorState error={item.error} onRetry={() => item.refetch()} />
          ) : i ? (
            <div className="grid gap-5">
              <div className="grid grid-cols-3 gap-2">
                <Card className="p-3">
                  <div className="text-xs font-semibold text-fg-subtle">{tr('Количество')}</div>
                  <div className={cn('tabular mt-1 text-xl font-extrabold', i.low ? 'text-danger' : 'text-fg')}>{i.quantity}</div>
                  {i.minQuantity !== null && <div className="text-xs text-fg-subtle">{tr('мин. {0}', i.minQuantity)}</div>}
                </Card>
                <Card className="p-3">
                  <div className="text-xs font-semibold text-fg-subtle">{tr('Состояние')}</div>
                  <Badge className="mt-2" tone={CONDITION_TONE[i.condition]}>
                    {CONDITION_LABEL[i.condition]}
                  </Badge>
                </Card>
                <Card className="p-3">
                  <div className="text-xs font-semibold text-fg-subtle">{tr('Цена')}</div>
                  <div className="tabular mt-1 text-xl font-extrabold text-fg">{i.price ? money(i.price) : '—'}</div>
                </Card>
              </div>
              {i.notes && <p className="whitespace-pre-wrap rounded-xl bg-surface-2 p-3 text-sm text-fg-muted">{i.notes}</p>}

              <div>
                <div className="mb-2 text-sm font-semibold text-fg">{tr('Действия')}</div>
                <div className="flex flex-wrap gap-2">
                  {MOVE_KINDS.filter((k) => (k === 'fixed' ? i.condition !== 'ok' : k === 'repair' ? i.condition === 'ok' : true))
                    .filter((k) => i.condition !== 'written_off' || k === 'fixed')
                    .map((k) => (
                      <Button key={k} size="sm" variant={k === 'write_off' ? 'danger-soft' : 'secondary'} onClick={() => setMove(k)}>
                        {k === 'transfer' ? <ArrowLeftRight /> : k === 'repair' || k === 'fixed' ? <Wrench /> : null}
                        {MOVE_LABEL[k]}
                      </Button>
                    ))}
                  <Button size="sm" variant="ghost" onClick={() => onEdit(i)}>
                    <Pencil /> {tr('Изменить')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRemove(true)}>
                    <Trash2 /> {tr('Удалить')}
                  </Button>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
                  <History className="size-4 text-fg-subtle" /> {tr('История')}
                </div>
                {moves.isLoading ? (
                  <Skeleton className="h-24" />
                ) : !moves.data?.length ? (
                  <p className="text-sm text-fg-subtle">{tr('Пока пусто')}</p>
                ) : (
                  <ol className="grid gap-3 border-l-2 border-line pl-4">
                    {moves.data.map((m) => (
                      <li key={m.id} className="relative">
                        <span
                          className={cn(
                            'absolute -left-[21px] top-1.5 size-2.5 rounded-full ring-4 ring-elevated',
                            m.kind === 'report' ? (m.resolved ? 'bg-fg-subtle' : 'bg-warning') : m.kind === 'write_off' ? 'bg-danger' : 'bg-brand-500',
                          )}
                        />
                        <div className="text-sm">
                          <span className="font-semibold text-fg">{MOVE_LABEL[m.kind]}</span>
                          {m.quantity !== null && (
                            <span className="tabular text-fg-muted">
                              {' '}
                              · {m.quantity} {tr('шт.')}
                            </span>
                          )}
                          {m.kind === 'transfer' && (m.fromBranch || m.toBranch) && (
                            <span className="text-fg-muted">
                              {' '}
                              · {m.fromBranch ?? '—'} → {m.toBranch ?? '—'}
                            </span>
                          )}
                          {m.kind === 'report' && m.resolved && (
                            <Badge size="sm" tone="success" className="ml-2">
                              {tr('Решено')}
                            </Badge>
                          )}
                        </div>
                        {m.comment && <div className="mt-0.5 text-sm text-fg-muted">{m.comment}</div>}
                        <div className="mt-0.5 text-xs text-fg-subtle">{[m.userName, dateTime(m.createdAt)].filter(Boolean).join(' · ')}</div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {i && (
        <MoveDialog
          item={i}
          kind={move}
          onClose={() => setMove(null)}
          onDone={() => {
            onChanged();
            setMove(null);
          }}
        />
      )}
      <ConfirmDialog
        open={remove}
        onOpenChange={setRemove}
        tone="danger"
        title={tr('Удалить позицию?')}
        description={tr('Если вещь сломалась или потерялась, лучше «Списание» — тогда останется история.')}
        confirmText={tr('Удалить')}
        onConfirm={async () => {
          try {
            await api(`/inventory/${id}`, { method: 'DELETE' });
            toast.success(tr('Удалено'));
            setRemove(false);
            onClose();
            onChanged();
          } catch (e) {
            toast.error(errText(e));
          }
        }}
      />
    </>
  );
}

function MoveDialog({ item, kind, onClose, onDone }: { item: InventoryItem; kind: InventoryMoveKind | null; onClose: () => void; onDone: () => void }) {
  const branches = useBranches();
  const [qty, setQty] = React.useState<number | ''>('');
  const [toBranch, setToBranch] = React.useState('');
  const [toGroup, setToGroup] = React.useState('');
  const [comment, setComment] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const groups = useGroups({ branchId: toBranch || undefined });
  React.useEffect(() => {
    if (!kind) return;
    setQty(kind === 'count' ? item.quantity : '');
    setToBranch(item.branchId ?? '');
    setToGroup(item.groupId ?? '');
    setComment('');
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const needsQty = kind === 'in' || kind === 'out' || kind === 'count';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (needsQty && qty === '') return toast.error(tr('Укажите количество'));
    setBusy(true);
    try {
      await api(`/inventory/${item.id}/moves`, {
        method: 'POST',
        body: {
          kind,
          quantity: needsQty ? Number(qty) : null,
          ...(kind === 'transfer' ? { toBranchId: toBranch || null, toGroupId: toGroup || null } : {}),
          comment: comment.trim() || null,
        },
      });
      toast.success(tr('Записано'));
      onDone();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="sm"
        title={kind ? MOVE_LABEL[kind] : ''}
        description={itemLabel(item)}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button type="submit" form="move-form" loading={busy} variant={kind === 'write_off' ? 'danger' : 'primary'}>
              {tr('Записать')}
            </Button>
          </>
        }
      >
        <form id="move-form" onSubmit={submit} className="grid gap-4">
          {needsQty && (
            <Field
              label={kind === 'count' ? tr('Сколько насчитали, шт.') : kind === 'in' ? tr('Сколько пришло, шт.') : tr('Сколько ушло, шт.')}
              hint={kind === 'out' ? tr('На учёте: {0} шт.', item.quantity) : undefined}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={kind === 'out' ? item.quantity : undefined}
                value={qty}
                onChange={(e) => setQty(e.target.value === '' ? '' : Number(e.target.value))}
                autoFocus
              />
            </Field>
          )}
          {kind === 'transfer' && (
            <>
              <Field label={tr('В филиал')}>
                <NativeSelect
                  value={toBranch}
                  onChange={(e) => {
                    setToBranch(e.target.value);
                    setToGroup('');
                  }}
                >
                  <option value="">{tr('Без филиала (склад)')}</option>
                  {(branches.data ?? [])
                    .filter((b) => b.isActive)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
              <Field label={tr('За группой')}>
                <NativeSelect value={toGroup} onChange={(e) => setToGroup(e.target.value)}>
                  <option value="">{tr('Не закреплено')}</option>
                  {(groups.data?.items ?? [])
                    .filter((g) => g.status !== 'archived')
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
            </>
          )}
          <Field label={tr('Комментарий')}>
            <Textarea
              rows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={kind === 'repair' ? tr('Что сломано, куда отвезли') : kind === 'write_off' ? tr('Почему списываем') : undefined}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
