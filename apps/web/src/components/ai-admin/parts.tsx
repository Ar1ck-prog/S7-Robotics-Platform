import * as React from 'react';
import { Switch } from '@/components/ui/form';
import { cn } from '@/lib/utils';

/** A switch with a visible label and explanation (the label is also the accessible name). */
export function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled,
  className,
}: {
  label: string;
  description?: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = React.useId();
  return (
    <div className={cn('flex items-start justify-between gap-4', className)}>
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-semibold text-fg">
          {label}
        </label>
        {description && <p className="mt-0.5 text-[13px] text-fg-subtle">{description}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-0.5" />
    </div>
  );
}

export function Note({
  tone = 'info',
  children,
  className,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  children: React.ReactNode;
  className?: string;
}) {
  const cls = {
    info: 'border-info/30 bg-info-soft text-fg',
    warning: 'border-warning/40 bg-warning-soft text-fg',
    danger: 'border-danger/30 bg-danger-soft text-fg',
    success: 'border-success/30 bg-success-soft text-fg',
  }[tone];
  return <div className={cn('rounded-xl border px-3.5 py-3 text-sm', cls, className)}>{children}</div>;
}

export const usd = (n: number | null | undefined, digits = 2) => `$${(n ?? 0).toFixed(digits)}`;
