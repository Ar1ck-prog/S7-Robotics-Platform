import { cva, type VariantProps } from 'class-variance-authority';
import { Avatar as AvatarPrimitive, Progress as ProgressPrimitive } from 'radix-ui';
import * as React from 'react';
import { avatarHue, cn, initials } from '@/lib/utils';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-line bg-surface shadow-card', className)} {...props} />;
}

export function CardHeader({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start gap-3 px-5 pt-5', className)}>
      {icon && <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg [&_svg]:size-[18px]">{icon}</div>}
      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] font-bold leading-6 text-fg">{title}</h3>
        {description && <p className="mt-0.5 text-[13px] text-fg-subtle">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5', className)} {...props} />;
}

export const badgeVariants = cva('inline-flex items-center gap-1 whitespace-nowrap rounded-full font-semibold [&_svg]:size-3', {
  variants: {
    tone: {
      neutral: 'bg-surface-2 text-fg-muted',
      brand: 'bg-primary-soft text-primary-soft-fg',
      success: 'bg-success-soft text-success',
      warning: 'bg-warning-soft text-warning',
      info: 'bg-info-soft text-info',
      danger: 'bg-danger-soft text-danger',
      outline: 'border border-line-strong text-fg-muted',
    },
    size: { sm: 'px-2 py-0.5 text-[11px]', md: 'px-2.5 py-1 text-xs' },
  },
  defaultVariants: { tone: 'neutral', size: 'md' },
});

export function Badge({
  className,
  tone,
  size,
  dot,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants> & { dot?: boolean }) {
  return (
    <span className={cn(badgeVariants({ tone, size }), className)} {...props}>
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {props.children}
    </span>
  );
}

export function Avatar({ name, src, size = 40, className }: { name?: string | null; src?: string | null; size?: number; className?: string }) {
  const hue = avatarHue(name ?? '?');
  return (
    <AvatarPrimitive.Root
      className={cn('relative inline-flex shrink-0 select-none overflow-hidden rounded-full ring-2 ring-surface', className)}
      style={{ width: size, height: size }}
    >
      {src && <AvatarPrimitive.Image src={src} alt={name ?? ''} className="size-full object-cover" />}
      <AvatarPrimitive.Fallback
        className="grid size-full place-items-center font-bold"
        style={{
          fontSize: Math.max(11, size * 0.36),
          background: `hsl(${hue} 85% 94%)`,
          color: `hsl(${hue} 55% 32%)`,
        }}
        delayMs={src ? 300 : 0}
      >
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

export function Progress({ value, className, tone = 'brand' }: { value: number; className?: string; tone?: 'brand' | 'success' | 'warning' | 'danger' }) {
  const color = { brand: 'bg-brand-500', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' }[tone];
  return (
    <ProgressPrimitive.Root className={cn('relative h-2 overflow-hidden rounded-full bg-surface-2', className)} value={value}>
      <ProgressPrimitive.Indicator
        className={cn('h-full rounded-full transition-[width] duration-500 ease-out', color)}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </ProgressPrimitive.Root>
  );
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('skeleton rounded-lg', className)} aria-hidden {...props} />;
}

export function Separator({ className }: { className?: string }) {
  return <div role="separator" className={cn('h-px w-full bg-line', className)} />;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-md border border-line-strong bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-fg-muted">{children}</kbd>;
}
