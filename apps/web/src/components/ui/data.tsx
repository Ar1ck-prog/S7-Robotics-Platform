import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Card, Skeleton } from './surface';
import { tr } from '@/lib/i18n';

/* ---------------- Page header ---------------- */

export function PageHeader({
  title,
  description,
  actions,
  back,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0 animate-rise">
        {back}
        <h1 className="text-2xl font-extrabold tracking-tight text-fg sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 text-sm text-fg-muted sm:text-[15px]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------------- Empty / error / loading ---------------- */

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14', className)}>
      <div className="relative mb-4">
        <div className="absolute inset-0 -m-3 rounded-full bg-brand-500/10 blur-xl" aria-hidden />
        <div className="relative grid size-14 place-items-center rounded-2xl border border-line bg-surface text-brand-500 shadow-card [&_svg]:size-6">
          {icon ?? <Inbox />}
        </div>
      </div>
      <h3 className="text-base font-bold text-fg">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-fg-subtle">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : tr('Не удалось загрузить данные');
  return (
    <EmptyState
      icon={<AlertTriangle className="text-danger" />}
      title={tr('Не получилось загрузить')}
      description={msg}
      action={
        onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            <RefreshCw /> {tr('Повторить')}
          </Button>
        )
      }
    />
  );
}

export function ListSkeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('grid gap-3', className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-full" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Stat tile ---------------- */

export function StatTile({
  label,
  value,
  icon,
  delta,
  hint,
  tone = 'brand',
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  delta?: { value: string; positive: boolean } | null;
  hint?: React.ReactNode;
  tone?: 'brand' | 'success' | 'warning' | 'danger' | 'neutral';
  className?: string;
}) {
  const toneCls = {
    brand: 'bg-primary-soft text-primary-soft-fg',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    danger: 'bg-danger-soft text-danger',
    neutral: 'bg-surface-2 text-fg-muted',
  }[tone];
  return (
    <Card className={cn('p-4 sm:p-5', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-fg-subtle">{label}</span>
        {icon && <span className={cn('grid size-8 place-items-center rounded-lg [&_svg]:size-4', toneCls)}>{icon}</span>}
      </div>
      <div className="tabular mt-2 text-2xl font-extrabold tracking-tight text-fg sm:text-[26px]">{value}</div>
      {(delta || hint) && (
        <div className="mt-1 flex items-center gap-1.5 text-xs">
          {delta && (
            <span className={cn('inline-flex items-center gap-0.5 font-bold', delta.positive ? 'text-success' : 'text-danger')}>
              {delta.positive ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
              {delta.value}
            </span>
          )}
          {hint && <span className="text-fg-subtle">{hint}</span>}
        </div>
      )}
    </Card>
  );
}

/* ---------------- Tabs & segmented ---------------- */

export const Tabs = TabsPrimitive.Root;
export const TabsContent = TabsPrimitive.Content;

export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('scrollbar-none mb-4 flex gap-1 overflow-x-auto border-b border-line', className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px inline-flex h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-semibold text-fg-subtle transition-colors hover:text-fg data-[state=active]:border-brand-500 data-[state=active]:text-fg [&_svg]:size-4',
        className,
      )}
      {...props}
    />
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="tablist" className={cn('inline-flex rounded-xl bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-lg px-3 font-semibold transition-all duration-150',
            size === 'sm' ? 'h-7 text-xs' : 'h-8 text-sm',
            value === o.value ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Table ---------------- */

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto">
      <table className={cn('w-full border-collapse text-sm', className)} {...props} />
    </div>
  );
}
export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        'whitespace-nowrap border-b border-line bg-surface-2/60 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-fg-subtle first:pl-5 last:pr-5',
        className,
      )}
      {...props}
    />
  );
}
export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('border-b border-line px-4 py-3 align-middle first:pl-5 last:pr-5', className)} {...props} />;
}
export function Tr({ className, onClick, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr className={cn('transition-colors last:[&>td]:border-b-0', onClick && 'cursor-pointer hover:bg-surface-2/60', className)} onClick={onClick} {...props} />
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm text-fg-subtle">
      <span className="tabular">
        {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} {tr('из')} {total}
      </span>
      <div className="flex gap-1">
        <Button variant="secondary" size="icon-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={tr('Назад')}>
          <ChevronLeft />
        </Button>
        <Button variant="secondary" size="icon-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={tr('Вперёд')}>
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

/* ---------------- Misc ---------------- */

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-[15px] font-bold text-fg">{children}</h2>
      {action}
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <span className="text-fg-subtle">{label}</span>
      <span className="text-right font-semibold text-fg">{children}</span>
    </div>
  );
}
