import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Send } from 'lucide-react';
import * as React from 'react';
import { Input } from '@/components/ui/form';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

export interface AuthOptions {
  otp: boolean;
  registration: boolean;
  channels: ('telegram' | 'sms' | 'console')[];
  telegramBot: string | null;
}

export interface OtpSent {
  channel: 'telegram' | 'sms' | 'console';
  resendIn: number;
  expiresIn: number;
  registered: boolean;
  devCode?: string;
}

export function useAuthOptions() {
  return useQuery({
    queryKey: ['auth-options'],
    queryFn: () => api<AuthOptions>('/auth/options'),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/** Keeps only digits of a Kazakhstan number and formats it as +7 701 123 45 67. */
export function formatPhoneInput(raw: string) {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('8')) d = '7' + d.slice(1);
  if (d && !d.startsWith('7')) d = '7' + d;
  // pasted a full number over the "+7" prefix
  if (d.length > 11) d = '7' + d.slice(-10);
  const p = [d.slice(0, 1), d.slice(1, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean);
  return p.length ? '+' + p.join(' ') : '';
}
export const phoneComplete = (v: string) => v.replace(/\D/g, '').length === 11;

export const PhoneInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string; onValueChange: (v: string) => void }
>(({ value, onValueChange, ...props }, ref) => (
  <Input
    ref={ref}
    type="tel"
    inputMode="tel"
    autoComplete="tel"
    placeholder="+7 701 123 45 67"
    value={value}
    onChange={(e) => onValueChange(formatPhoneInput(e.target.value))}
    onFocus={(e) => {
      if (!value) onValueChange('+7 ');
      props.onFocus?.(e);
    }}
    {...props}
  />
));
PhoneInput.displayName = 'PhoneInput';

/** Six separate cells; paste, SMS autofill (one-time-code) and backspace across cells work. */
export function OtpInput({
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const refs = React.useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');

  const set = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete?.(clean);
    return clean;
  };

  React.useEffect(() => {
    refs.current[Math.min(value.length, 5)]?.focus();
    // focus only when the step opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex justify-between gap-2" role="group" aria-label={tr('Код из сообщения')}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={tr('Цифра {0}', i + 1)}
          aria-invalid={invalid}
          maxLength={i === 0 ? 6 : 1}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '');
            if (v.length > 1) {
              // paste or SMS autofill into one cell
              const clean = set(v);
              refs.current[Math.min(clean.length, 5)]?.focus();
              return;
            }
            const arr = digits.slice();
            arr[i] = v;
            set(arr.join(''));
            if (v && i < 5) refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digits[i] && i > 0) {
              const arr = digits.slice();
              arr[i - 1] = '';
              set(arr.join(''));
              refs.current[i - 1]?.focus();
              e.preventDefault();
            }
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
            if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
          }}
          onPaste={(e) => {
            e.preventDefault();
            const clean = set(e.clipboardData.getData('text'));
            refs.current[Math.min(clean.length, 5)]?.focus();
          }}
          className={cn(
            'tabular h-14 w-full min-w-0 rounded-xl border bg-surface text-center text-2xl font-bold outline-none transition-[border-color,box-shadow] duration-150',
            'border-line focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:opacity-60',
            d && 'border-line-strong',
            invalid && 'border-danger focus:border-danger focus:ring-danger/15',
          )}
        />
      ))}
    </div>
  );
}

/** Countdown for "send again". */
export function useCountdown() {
  const [left, setLeft] = React.useState(0);
  React.useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft] as const;
}

export const CHANNEL_TEXT: Record<OtpSent['channel'], string> = {
  telegram: tr('Отправили код в Telegram'),
  sms: tr('Отправили SMS с кодом'),
  console: tr('Код создан'),
};

export function SentHint({ sent, phone, onFill }: { sent: OtpSent; phone: string; onFill: (c: string) => void }) {
  return (
    <div className="grid gap-3">
      <p className="text-[15px] text-fg-muted">
        {CHANNEL_TEXT[sent.channel]} {tr('на номер')} <span className="tabular font-semibold text-fg">{phone}</span>
        {sent.channel === 'telegram' && <Send className="ml-1 inline size-4 text-primary" />}
      </p>
      {sent.devCode && (
        <button
          type="button"
          onClick={() => onFill(sent.devCode!)}
          className="flex items-center gap-3 rounded-xl border border-dashed border-warning/40 bg-warning-soft px-3.5 py-2.5 text-left text-sm text-fg transition-colors hover:border-warning"
        >
          <FlaskConical className="size-4 shrink-0 text-warning" />
          <span>
            {tr('Тестовый режим, SMS не отправляется. Код:')} <b className="tabular tracking-widest">{sent.devCode}</b> {tr('— нажмите, чтобы вставить')}
          </span>
        </button>
      )}
    </div>
  );
}

export function errorText(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback;
}
export function errorDetails<T>(e: unknown): Partial<T> {
  return e instanceof ApiError && e.details && typeof e.details === 'object' ? (e.details as Partial<T>) : {};
}
