import { X } from 'lucide-react';
import { Dialog as D, DropdownMenu as DM, Popover as P, Tooltip as T } from 'radix-ui';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { tr } from '@/lib/i18n';

/* ---------------- Dialog (centered on desktop, bottom sheet on phones) ---------------- */

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
  size = 'md',
  footer,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
}) {
  const width = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[size];
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
      <D.Content
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-3xl border border-line bg-elevated shadow-pop outline-none data-[state=open]:animate-rise',
          'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:data-[state=open]:animate-scale-in',
          width,
          className,
        )}
      >
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden />
        <div className="flex items-start gap-3 px-5 pb-2 pt-4 sm:px-6 sm:pt-5">
          <div className="min-w-0 flex-1">
            <D.Title className="text-lg font-bold text-fg">{title}</D.Title>
            {description ? (
              <D.Description className="mt-1 text-sm text-fg-subtle">{description}</D.Description>
            ) : (
              <D.Description className="sr-only">{typeof title === 'string' ? title : tr('Диалог')}</D.Description>
            )}
          </div>
          <D.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label={tr('Закрыть')}>
              <X />
            </Button>
          </D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-2 sm:px-6">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 pb-safe sm:flex-row sm:justify-end sm:px-6">{footer}</div>}
      </D.Content>
    </D.Portal>
  );
}

/* ---------------- Side sheet ---------------- */

export function SheetContent({
  title,
  children,
  side = 'right',
  className,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
  side?: 'left' | 'right';
  className?: string;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-slate-950/40 data-[state=open]:animate-fade-in" />
      <D.Content
        className={cn(
          'fixed inset-y-0 z-50 flex w-[86vw] max-w-sm flex-col border-line bg-elevated shadow-pop outline-none data-[state=open]:animate-fade-in',
          side === 'right' ? 'right-0 border-l' : 'left-0 border-r',
          className,
        )}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <D.Title className="font-bold">{title}</D.Title>
          <D.Description className="sr-only">{typeof title === 'string' ? title : tr('Панель')}</D.Description>
          <D.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label={tr('Закрыть')}>
              <X />
            </Button>
          </D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </D.Content>
    </D.Portal>
  );
}

/* ---------------- Confirm dialog (instead of window.confirm) ---------------- */

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText = tr('Подтвердить'),
  tone = 'primary',
  loading,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: React.ReactNode;
  confirmText?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="sm"
        title={title}
        description={description}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
              {confirmText}
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

/* ---------------- Dropdown menu ---------------- */

export const Menu = DM.Root;
export const MenuTrigger = DM.Trigger;

export function MenuContent({ className, align = 'end', ...props }: React.ComponentProps<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={6}
        className={cn('z-50 min-w-48 rounded-xl border border-line bg-elevated p-1.5 shadow-pop data-[state=open]:animate-scale-in', className)}
        {...props}
      />
    </DM.Portal>
  );
}

export function MenuItem({ className, danger, ...props }: React.ComponentProps<typeof DM.Item> & { danger?: boolean }) {
  return (
    <DM.Item
      className={cn(
        'flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium outline-none data-[highlighted]:bg-surface-2 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-fg-subtle',
        danger && 'text-danger [&_svg]:text-danger',
        className,
      )}
      {...props}
    />
  );
}

export function MenuLabel({ children }: { children: React.ReactNode }) {
  return <DM.Label className="px-2.5 pb-1 pt-1.5 text-xs font-semibold text-fg-subtle">{children}</DM.Label>;
}

export function MenuSeparator() {
  return <DM.Separator className="my-1 h-px bg-line" />;
}

/* ---------------- Popover & Tooltip ---------------- */

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ className, ...props }: React.ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        sideOffset={6}
        className={cn('z-50 rounded-xl border border-line bg-elevated p-3 shadow-pop data-[state=open]:animate-scale-in', className)}
        {...props}
      />
    </P.Portal>
  );
}

export function Tooltip({ content, children }: { content: React.ReactNode; children: React.ReactNode }) {
  return (
    <T.Provider delayDuration={300}>
      <T.Root>
        <T.Trigger asChild>{children}</T.Trigger>
        <T.Portal>
          <T.Content
            sideOffset={6}
            className="z-50 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-pop data-[state=delayed-open]:animate-fade-in dark:bg-slate-100 dark:text-slate-900"
          >
            {content}
          </T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}
