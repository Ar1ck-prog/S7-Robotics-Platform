import { Search, UserRoundCheck } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/data';
import { Field, Input } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { money } from '@/lib/format';
import { tr } from '@/lib/i18n';

export interface PaymentCandidate {
  invoiceId: string;
  studentId: string;
  studentName: string;
  parentId: string;
  parentName: string;
  parentPhone: string;
  period: string;
  amount: number;
  paidAmount: number;
  balance: number;
  dueDate: string;
  status: string;
}

/** Admin-only local CRM lookup. The entered number is matched to a parent's phone; Kaspi is never contacted. */
export function PaymentLookupDialog({
  open,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (invoiceId: string) => void;
}) {
  const [phone, setPhone] = React.useState('');
  const [items, setItems] = React.useState<PaymentCandidate[] | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setPhone('');
      setItems(null);
      setBusy(false);
    }
  }, [open]);

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) return;
    setBusy(true);
    try {
      setItems(await api<PaymentCandidate[]>('/payments/lookup', { query: { phone: phone.trim() } }));
    } catch (error) {
      setItems(null);
      toast.error(error instanceof ApiError ? error.message : tr('Не получилось найти начисления'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="md"
        title={tr('Внести оплату по номеру')}
        description={tr('Введите номер, с которого родитель переводит в Kaspi. Поиск идёт только по номеру родителя в CRM — Kaspi не запрашивается.')}
      >
        <form onSubmit={lookup} className="grid gap-3">
          <Field label={tr('Номер плательщика')}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="+7 701 123 45 67" autoFocus />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" loading={busy} disabled={!phone.trim()}>
              <Search /> {tr('Найти начисления')}
            </Button>
          </div>
        </form>

        {items !== null && (
          <div className="mt-5">
            {items.length === 0 ? (
              <EmptyState
                compact
                title={tr('Открытых начислений не найдено')}
                description={tr('Проверьте номер: он должен быть указан у родителя в карточке семьи.')}
              />
            ) : (
              <div className="grid gap-2">
                <p className="text-sm text-fg-muted">{tr('Выберите ученика и начисление для оплаты.')}</p>
                {items.map((item) => (
                  <button
                    key={item.invoiceId}
                    type="button"
                    onClick={() => onSelect(item.invoiceId)}
                    className="flex items-center gap-3 rounded-xl border border-line p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-primary-soft/40"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-success-soft text-success">
                      <UserRoundCheck className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-fg">{item.studentName}</span>
                      <span className="block truncate text-[13px] text-fg-subtle">{item.parentName}</span>
                    </span>
                    <span className="grid justify-items-end gap-1">
                      <span className="tabular font-bold text-fg">{money(item.balance)}</span>
                      <Badge size="sm" tone="warning">
                        {tr('к оплате')}
                      </Badge>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
