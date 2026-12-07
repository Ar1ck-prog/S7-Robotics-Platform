import { ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Badge } from '@/components/ui/surface';
import { INVOICE_STATUS, type InvoiceLine, type InvoiceStatus, monthLabel, shiftPeriod } from '@/lib/finance';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

export function MonthPicker({ value, onChange, max }: { value: string; onChange: (p: string) => void; max?: string }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-xs">
      <Button variant="ghost" size="icon-sm" onClick={() => onChange(shiftPeriod(value, -1))} aria-label={tr('Предыдущий месяц')}>
        <ChevronLeft />
      </Button>
      <span className="min-w-[132px] text-center text-sm font-bold text-fg">{monthLabel(value)}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!!max && value >= max}
        onClick={() => onChange(shiftPeriod(value, 1))}
        aria-label={tr('Следующий месяц')}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}

export function InvoiceStatusBadge({ status, size }: { status: InvoiceStatus; size?: 'sm' | 'md' }) {
  const s = INVOICE_STATUS[status];
  return (
    <Badge tone={s.tone} size={size} dot>
      {s.label}
    </Badge>
  );
}

/** Amount typed in tenge, stored in tiyn. Empty input → null. */
export function MoneyInput({
  value,
  onChange,
  className,
  allowNegative,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: number | null;
  onChange: (tiyn: number | null) => void;
  allowNegative?: boolean;
}) {
  const [text, setText] = React.useState(value === null ? '' : String(value / 100));
  React.useEffect(() => {
    const parsed = text.trim() === '' ? null : Math.round(Number(text.replace(',', '.').replace(/\s/g, '')) * 100);
    if (parsed !== value) setText(value === null ? '' : String(value / 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className={cn('relative', className)}>
      <Input
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          const t = e.target.value.replace(allowNegative ? /[^\d.,\s-]/g : /[^\d.,\s]/g, '');
          setText(t);
          const n = Number(t.replace(',', '.').replace(/\s/g, ''));
          onChange(t.trim() === '' || t.trim() === '-' || Number.isNaN(n) ? null : Math.round(n * 100));
        }}
        className="tabular pr-9"
        {...props}
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-fg-subtle">₸</span>
    </div>
  );
}

/** How an invoice was counted: one row per line, formula underneath, total at the bottom. */
export function BreakdownList({ lines, total, className }: { lines: InvoiceLine[]; total: number; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-xl border border-line', className)}>
      <ul className="divide-y divide-line">
        {lines.map((l, i) => (
          <li key={i} className="flex items-start justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-fg">{l.label}</div>
              {l.formula && <div className="mt-0.5 text-xs text-fg-subtle">{l.formula}</div>}
            </div>
            <div className={cn('tabular shrink-0 text-sm font-bold', l.amount < 0 ? 'text-success' : 'text-fg')}>{money(l.amount)}</div>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-4 bg-surface-2/70 px-4 py-3">
        <span className="text-sm font-bold text-fg">{tr('Итого к оплате')}</span>
        <span className="tabular text-base font-extrabold text-fg">{money(total)}</span>
      </div>
    </div>
  );
}

/** Thin progress bar: paid / billed. */
export function PaidBar({ paid, amount, className }: { paid: number; amount: number; className?: string }) {
  const pct = amount > 0 ? Math.min(100, Math.round((paid / amount) * 100)) : 100;
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-surface-2', className)} aria-label={tr('Оплачено {0}%', pct)}>
      <div
        className={cn('h-full rounded-full transition-all', pct >= 100 ? 'bg-success' : pct > 0 ? 'bg-warning' : 'bg-transparent')}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
