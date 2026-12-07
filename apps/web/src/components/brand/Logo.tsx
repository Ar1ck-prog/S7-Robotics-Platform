import { useId } from 'react';
import { cn } from '@/lib/utils';

/** S7 Robotics mark: an inverted "S" drawn as an infinity sign. */
export function LogoMark({ className, mono }: { className?: string; mono?: boolean }) {
  // unique per instance: a gradient inside a display:none subtree does not render in Chrome
  const id = `lg-s7-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 100 56" fill="none" className={cn('h-6 w-auto', className)} aria-hidden>
      {!mono && (
        <defs>
          <linearGradient id={id} x1="8" y1="8" x2="92" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#47B1EE" />
            <stop offset="0.55" stopColor="#1E9BE6" />
            <stop offset="1" stopColor="#0F64A0" />
          </linearGradient>
        </defs>
      )}
      <path
        d="M39.6 14.2 A18 18 0 1 0 28 46 C44 46 56 10 72 10 A18 18 0 1 1 60.4 41.8"
        stroke={mono ? 'currentColor' : `url(#${id})`}
        strokeWidth="11"
        strokeLinecap="round"
      />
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
          <div className="mt-0.5 text-[11px] font-semibold text-fg-subtle">Платформа центра</div>
        </div>
      )}
    </div>
  );
}
