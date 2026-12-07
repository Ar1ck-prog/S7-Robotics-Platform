import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, Info, KeyRound, MessageSquareText } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { errorDetails, errorText, OtpInput, type OtpSent, PhoneInput, phoneComplete, SentHint, useAuthOptions, useCountdown } from '@/components/auth/otp';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, PasswordInput } from '@/components/ui/form';
import { api } from '@/lib/api';
import { homeFor, useAuth } from '@/lib/auth';
import type { User } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AuthLayout } from './AuthLayout';
import { tr } from '@/lib/i18n';

type Mode = 'code' | 'password';

export function LoginPage() {
  const { user } = useAuth();
  const options = useAuthOptions();
  const [mode, setMode] = React.useState<Mode | null>(null);
  const effective: Mode = mode ?? (options.data?.otp ? 'code' : 'password');

  if (user) return <Navigate to={homeFor(user.role)} replace />;

  return (
    <AuthLayout>
      <div className="animate-rise">
        <h1 className="text-[28px] font-extrabold tracking-tight">{tr('Вход в платформу')}</h1>
        <p className="mt-2 text-[15px] text-fg-muted">
          {effective === 'code' ? tr('Введите номер телефона — пришлём одноразовый код.') : tr('Войдите по номеру телефона или email и паролю.')}
        </p>
      </div>

      {options.data?.otp && (
        <div role="tablist" aria-label={tr('Способ входа')} className="mt-7 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
          {(
            [
              ['code', tr('По коду'), MessageSquareText],
              ['password', tr('По паролю'), KeyRound],
            ] as const
          ).map(([m, label, Icon]) => (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={effective === m}
              onClick={() => setMode(m)}
              className={cn(
                'flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all duration-150',
                effective === m ? 'bg-surface text-fg shadow-card' : 'text-fg-muted hover:text-fg',
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      )}

      <div className={cn(options.data?.otp ? 'mt-6' : 'mt-8')}>
        {effective === 'code' ? <CodeLogin key="code" /> : <PasswordLogin key="password" otp={!!options.data?.otp} />}
      </div>

      <p className="mt-10 text-center text-sm text-fg-muted">
        {options.data?.registration ? (
          <>
            {tr('Родитель и ещё нет аккаунта?')}{' '}
            <Link to="/register" className="font-semibold text-primary hover:underline">
              {tr('Зарегистрироваться')}
            </Link>
          </>
        ) : (
          <span className="text-xs text-fg-subtle">{tr('Аккаунты создаёт администрация центра и отправляет приглашение.')}</span>
        )}
      </p>
    </AuthLayout>
  );
}

function useAfterLogin() {
  const { acceptSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  return (s: { accessToken: string; user: User }) => {
    acceptSession(s);
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && !['/login', '/register'].includes(from) ? from : homeFor(s.user.role), { replace: true });
  };
}

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger animate-rise">
      {children}
    </div>
  );
}

function CodeLogin() {
  const done = useAfterLogin();
  const [phone, setPhone] = React.useState('');
  const [sent, setSent] = React.useState<OtpSent | null>(null);
  const [code, setCode] = React.useState('');
  const [consent, setConsent] = React.useState(false);
  const [needConsent, setNeedConsent] = React.useState(false);
  const [error, setError] = React.useState<React.ReactNode>(null);
  const [busy, setBusy] = React.useState(false);
  const [left, setLeft] = useCountdown();

  const request = async () => {
    setError(null);
    if (!phoneComplete(phone)) return setError(tr('Введите номер полностью: +7 7XX XXX XX XX'));
    setBusy(true);
    try {
      const r = await api<OtpSent>('/auth/otp/request', { method: 'POST', body: { phone, purpose: 'login' } });
      setSent(r);
      setCode('');
      setLeft(r.resendIn);
    } catch (e) {
      const d = errorDetails<{ registered: boolean; resendIn: number }>(e);
      if (d.resendIn) setLeft(d.resendIn);
      if (d.registered === false) {
        setError(
          <>
            {tr('Аккаунт с этим номером не найден.')}{' '}
            <Link to={`/register?phone=${encodeURIComponent(phone)}`} className="underline">
              {tr('Зарегистрироваться')}
            </Link>
          </>,
        );
      } else setError(errorText(e, tr('Не удалось отправить код')));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6) return;
    setError(null);
    setBusy(true);
    try {
      done(await api('/auth/otp/verify', { method: 'POST', body: { phone, code: value, consent: consent || undefined } }));
    } catch (e) {
      if (errorDetails<{ consentRequired: boolean }>(e).consentRequired) {
        setNeedConsent(true);
        setError(tr('Это ваш первый вход — подтвердите согласие ниже.'));
      } else {
        setError(errorText(e, tr('Не удалось войти')));
        setCode('');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!sent) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void request();
        }}
        className="grid gap-4"
        noValidate
      >
        <Field label={tr('Номер телефона')} htmlFor="phone">
          <PhoneInput id="phone" value={phone} onValueChange={setPhone} autoFocus />
        </Field>
        {error && <ErrorBox>{error}</ErrorBox>}
        <Button type="submit" size="lg" loading={busy} className="mt-1 w-full">
          {tr('Получить код')} <ArrowRight />
        </Button>
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void verify();
      }}
      className="grid gap-5 animate-rise"
      noValidate
    >
      <SentHint
        sent={sent}
        phone={phone}
        onFill={(c) => {
          setCode(c);
          void verify(c);
        }}
      />
      <OtpInput value={code} onChange={setCode} onComplete={(c) => !needConsent && void verify(c)} disabled={busy} invalid={!!error && !needConsent} />
      {needConsent && <ConsentBox checked={consent} onChange={setConsent} />}
      {error && <ErrorBox>{error}</ErrorBox>}
      <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6 || (needConsent && !consent)} className="w-full">
        {tr('Войти')} <ArrowRight />
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          onClick={() => {
            setSent(null);
            setError(null);
          }}
          className="inline-flex items-center gap-1.5 font-semibold text-fg-muted hover:text-fg"
        >
          <ArrowLeft className="size-4" /> {tr('Другой номер')}
        </button>
        {left > 0 ? (
          <span className="tabular text-fg-subtle">
            {tr('Новый код через')} {left} {tr('с')}
          </span>
        ) : (
          <button type="button" onClick={() => void request()} className="font-semibold text-primary hover:underline" disabled={busy}>
            {tr('Отправить ещё раз')}
          </button>
        )}
      </div>
    </form>
  );
}

export function ConsentBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer gap-3 rounded-xl border border-line bg-surface-2/60 p-3.5 text-sm">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <span className="text-fg-muted">
        {tr(
          'Даю согласие на сбор и обработку моих персональных данных и данных моего ребёнка в соответствии с Законом РК «О персональных данных и их защите».',
        )}
      </span>
    </label>
  );
}

const schema = z.object({
  login: z.string().trim().min(3, tr('Введите телефон или email')),
  password: z.string().min(1, tr('Введите пароль')),
});
type Form = z.infer<typeof schema>;

function PasswordLogin({ otp }: { otp: boolean }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = React.useState<string | null>(null);
  const [forgot, setForgot] = React.useState(false);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const u = await login(v.login, v.password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : homeFor(u.role), { replace: true });
    } catch (e) {
      setError(errorText(e, tr('Не удалось войти')));
    }
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <Field label={tr('Телефон или email')} htmlFor="login" error={formState.errors.login?.message}>
        <Input
          id="login"
          autoComplete="username"
          inputMode="email"
          placeholder="+7 701 123 45 67"
          aria-invalid={!!formState.errors.login}
          autoFocus
          {...register('login')}
        />
      </Field>
      <Field label={tr('Пароль')} htmlFor="password" error={formState.errors.password?.message}>
        <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!formState.errors.password} {...register('password')} />
      </Field>
      {error && <ErrorBox>{error}</ErrorBox>}
      <Button type="submit" size="lg" loading={formState.isSubmitting} className="mt-2 w-full">
        {tr('Войти')} <ArrowRight />
      </Button>
      <button type="button" onClick={() => setForgot((f) => !f)} className="justify-self-center text-sm font-semibold text-primary hover:underline">
        {tr('Забыли пароль?')}
      </button>
      {forgot && (
        <div className="flex gap-3 rounded-xl bg-primary-soft p-3.5 text-sm text-primary-soft-fg animate-rise">
          <Info className="mt-0.5 size-4 shrink-0" />
          <p>
            {otp
              ? tr('Войдите по коду из SMS (вкладка «По коду»), затем задайте новый пароль в профиле.')
              : tr('Обратитесь к администратору центра — он отправит вам ссылку для нового пароля. Ссылка действует 72 часа.')}
          </p>
        </div>
      )}
    </form>
  );
}
