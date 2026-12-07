import { useId } from 'react';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/** Path of the S7 mark: the letter "S" lying on its left side. Shared with public/logo.svg and favicon.svg. */
export const LOGO_PATH = 'M34.5 12.14 A19 19 0 1 0 44.41 39.59 L55.59 20.41 A19 19 0 1 1 65.5 47.86';

/** S7 Robotics mark: the letter "S" lying on its left side. */
export function LogoMark({ className, mono }: { className?: string; mono?: boolean }) {
  // unique per instance: a gradient inside a display:none subtree does not render in Chrome
  const id = `lg-s7-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 100 60" fill="none" className={cn('h-6 w-auto', className)} aria-hidden>
      {!mono && (
        <defs>
          <linearGradient id={id} x1="4" y1="8" x2="96" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#47B1EE" />
            <stop offset="0.55" stopColor="#1E9BE6" />
            <stop offset="1" stopColor="#0F64A0" />
          </linearGradient>
        </defs>
      )}
      <path d={LOGO_PATH} stroke={mono ? 'currentColor' : `url(#${id})`} strokeWidth="12" />
    </svg>
  );
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)} aria-label="S7 Robotics">
      <LogoMark className="h-7" />
      {!compact && (
        <div className="leading-none">
          <div className="text-[15px] font-extrabold tracking-tight text-fg">S7 Robotics</div>
          <div className="mt-0.5 text-[11px] font-semibold text-fg-subtle">{tr('Платформа центра')}</div>
        </div>
      )}
    </div>
  );
}
