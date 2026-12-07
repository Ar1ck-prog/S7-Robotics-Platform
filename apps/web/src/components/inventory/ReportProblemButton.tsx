import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Wrench } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, NativeSelect, Switch, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { api, ApiError } from '@/lib/api';
import { tr } from '@/lib/i18n';
import { CONDITION_LABEL, type InventoryItem, itemLabel } from '@/lib/inventory';

/**
 * «Сломалось»: a mentor picks the kit (the group's own first), writes what happened and every admin gets a
 * notification with a link to the item. Marking it broken takes the kit out of the «working» count.
 */
export function ReportProblemButton({ groupId, variant = 'secondary', className }: { groupId?: string; variant?: 'secondary' | 'ghost'; className?: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [itemId, setItemId] = React.useState('');
  const [comment, setComment] = React.useState('');
  const [broken, setBroken] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const items = useQuery({ queryKey: ['inventory', 'mentor'], queryFn: () => api<InventoryItem[]>('/inventory'), enabled: open, staleTime: 60_000 });

  const sorted = React.useMemo(() => {
    const list = items.data ?? [];
    const own = list.filter((i) => groupId && i.groupId === groupId);
    return { own, rest: list.filter((i) => !own.includes(i)) };
  }, [items.data, groupId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemId) return toast.error(tr('Выберите, что сломалось'));
    if (comment.trim().length < 3) return toast.error(tr('Опишите, что случилось'));
    setBusy(true);
    try {
      await api('/inventory/reports', { method: 'POST', body: { itemId, comment: comment.trim(), broken } });
      toast.success(tr('Администратор получил сообщение'));
      qc.invalidateQueries({ queryKey: ['inventory'] });
      setOpen(false);
      setItemId('');
      setComment('');
      setBroken(true);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Не получилось'));
    } finally {
      setBusy(false);
    }
  };

  const option = (i: InventoryItem) => (
    <option key={i.id} value={i.id}>
      {itemLabel(i)}
      {i.condition !== 'ok' ? ` — ${CONDITION_LABEL[i.condition].toLowerCase()}` : ''}
    </option>
  );

  return (
    <>
      <Button size="sm" variant={variant} className={className} onClick={() => setOpen(true)} data-testid="report-problem">
        <Wrench /> {tr('Сообщить о поломке')}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent
          size="sm"
          title={tr('Сообщить о поломке')}
          description={tr('Набор, планшет или что-то ещё сломалось или потерялось — администратор сразу увидит.')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                {tr('Отмена')}
              </Button>
              <Button type="submit" form="report-form" loading={busy}>
                {tr('Отправить')}
              </Button>
            </>
          }
        >
          <form id="report-form" onSubmit={submit} className="grid gap-4">
            <Field label={tr('Что сломалось')} required>
              <NativeSelect value={itemId} onChange={(e) => setItemId(e.target.value)} disabled={items.isLoading}>
                <option value="">{items.isLoading ? tr('Загрузка…') : tr('Выберите из списка')}</option>
                {sorted.own.length > 0 && <optgroup label={tr('Наборы группы')}>{sorted.own.map(option)}</optgroup>}
                {sorted.rest.length > 0 && <optgroup label={tr('Весь инвентарь филиала')}>{sorted.rest.map(option)}</optgroup>}
              </NativeSelect>
            </Field>
            {items.data && items.data.length === 0 && (
              <p className="text-sm text-fg-subtle">{tr('Инвентарь вашего филиала ещё не заведён — напишите администратору в чат.')}</p>
            )}
            <Field label={tr('Что случилось')} required>
              <Textarea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={1000}
                placeholder={tr('Не крутится мотор, не хватает двух осей, треснул экран…')}
              />
            </Field>
            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-line p-3">
              <span>
                <span className="block text-sm font-semibold">{tr('Пользоваться нельзя')}</span>
                <span className="block text-[13px] text-fg-subtle">{tr('Отметим «нужен ремонт», пока администратор не починит')}</span>
              </span>
              <Switch checked={broken} onCheckedChange={setBroken} aria-label={tr('Пользоваться нельзя')} />
            </label>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
