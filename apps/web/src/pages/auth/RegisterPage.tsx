import { ArrowLeft, ArrowRight, Baby, CheckCircle2 } from 'lucide-react';
import * as React from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import {
  errorDetails,
  errorText,
  formatPhoneInput,
  OtpInput,
  type OtpSent,
  PhoneInput,
  phoneComplete,
  SentHint,
  useAuthOptions,
  useCountdown,
} from '@/components/auth/otp';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { api } from '@/lib/api';
import { homeFor, useAuth } from '@/lib/auth';
import type { User } from '@/lib/types';
import { AuthLayout } from './AuthLayout';
import { ConsentBox } from './LoginPage';
import { tr } from '@/lib/i18n';

interface Draft {
  fullName: string;
  phone: string;
  childName: string;
  childAge: string;
  consent: boolean;
}

/**
 * Parent self-registration: details → code from SMS/Telegram → account.
 * If the centre already added this phone, the existing account is activated instead.
 * New parents appear for admins as a «new» lead.
 */
export function RegisterPage() {
  const { user, acceptSession } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const options = useAuthOptions();
  const [d, setD] = React.useState<Draft>({ fullName: '', phone: formatPhoneInput(params.get('phone') ?? ''), childName: '', childAge: '', consent: false });
  const [errors, setErrors] = React.useState<Partial<Record<keyof Draft, string>>>({});
  const [sent, setSent] = React.useState<OtpSent | null>(null);
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<React.ReactNode>(null);
  const [busy, setBusy] = React.useState(false);
  const [left, setLeft] = useCountdown();

  if (user) return <Navigate to={homeFor(user.role)} replace />;
  if (options.data && !options.data.registration) {
    return (
      <AuthLayout>
        <h1 className="text-[28px] font-extrabold tracking-tight">{tr('Регистрация закрыта')}</h1>
        <p className="mt-3 text-[15px] text-fg-muted">
          {tr('Аккаунт для родителя создаёт администратор центра. Позвоните или напишите нам — пришлём приглашение.')}
        </p>
        <Button asChild size="lg" variant="secondary" className="mt-8 w-full">
          <Link to="/login">{tr('Ко входу')}</Link>
        </Button>
      </AuthLayout>
    );
  }

  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  const validate = () => {
    const e: typeof errors = {};
    if (d.fullName.trim().length < 2) e.fullName = tr('Как к вам обращаться?');
    if (!phoneComplete(d.phone)) e.phone = tr('Номер полностью: +7 7XX XXX XX XX');
    const age = Number(d.childAge);
    if (d.childAge && (!Number.isInteger(age) || age < 3 || age > 18)) e.childAge = tr('От 3 до 18');
    if (!d.consent) e.consent = tr('Нужно согласие');
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const request = async () => {
    setError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const r = await api<OtpSent>('/auth/otp/request', { method: 'POST', body: { phone: d.phone, purpose: 'register' } });
      setSent(r);
      setCode('');
      setLeft(r.resendIn);
    } catch (e) {
      const det = errorDetails<{ registered: boolean; resendIn: number }>(e);
      if (det.resendIn) setLeft(det.resendIn);
      if (det.registered) {
        setError(
          <>
            {tr('Этот номер уже зарегистрирован.')}{' '}
            <Link to="/login" className="underline">
              {tr('Войти')}
            </Link>
          </>,
        );
      } else setError(errorText(e, tr('Не удалось отправить код')));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (value = code) => {
    if (value.length !== 6) return;
    setError(null);
    setBusy(true);
    try {
      const s = await api<{ accessToken: string; user: User }>('/auth/register', {
        method: 'POST',
        body: {
          phone: d.phone,
          code: value,
          fullName: d.fullName,
          childName: d.childName.trim() || undefined,
          childAge: d.childAge ? Number(d.childAge) : undefined,
          consent: d.consent,
        },
      });
      acceptSession(s);
      navigate(homeFor(s.user.role), { replace: true, state: { welcome: true } });
    } catch (e) {
      setError(errorText(e, tr('Не удалось зарегистрироваться')));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <div className="animate-rise">
        <div className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
          <span className={sent ? 'text-fg-subtle' : ''}>{tr('1. О вас')}</span>
          <span className="h-px w-6 bg-line-strong" />
          <span className={sent ? '' : 'text-fg-subtle'}>{tr('2. Код')}</span>
        </div>
        <h1 className="text-[28px] font-extrabold tracking-tight">{sent ? tr('Подтвердите номер') : tr('Регистрация родителя')}</h1>
        {!sent && <p className="mt-2 text-[15px] text-fg-muted">{tr('Расписание, успехи ребёнка, фидбэк ментора и оплата — в одном кабинете.')}</p>}
      </div>

      {!sent ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void request();
          }}
          className="mt-8 grid gap-4"
          noValidate
        >
          <Field label={tr('Ваше имя и фамилия')} htmlFor="fullName" error={errors.fullName} required>
            <Input
              id="fullName"
              autoComplete="name"
              placeholder={tr('Айгерим Нурланова')}
              value={d.fullName}
              onChange={(e) => patch({ fullName: e.target.value })}
              aria-invalid={!!errors.fullName}
              autoFocus
            />
          </Field>
          <Field label={tr('Телефон')} htmlFor="phone" error={errors.phone} required>
            <PhoneInput id="phone" value={d.phone} onValueChange={(phone) => patch({ phone })} aria-invalid={!!errors.phone} />
          </Field>
          <div className="rounded-2xl border border-line p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-bold">
              <Baby className="size-4 text-primary" /> {tr('Ребёнок')} <span className="font-medium text-fg-subtle">{tr('— необязательно')}</span>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
              <Field label={tr('Имя')} htmlFor="childName">
                <Input id="childName" placeholder={tr('Алихан')} value={d.childName} onChange={(e) => patch({ childName: e.target.value })} />
              </Field>
              <Field label={tr('Возраст')} htmlFor="childAge" error={errors.childAge}>
                <Input
                  id="childAge"
                  inputMode="numeric"
                  placeholder="9"
                  value={d.childAge}
                  onChange={(e) => patch({ childAge: e.target.value.replace(/\D/g, '').slice(0, 2) })}
                  aria-invalid={!!errors.childAge}
                />
              </Field>
            </div>
          </div>
          <div>
            <ConsentBox checked={d.consent} onChange={(consent) => patch({ consent })} />
            {errors.consent && <p className="mt-1.5 text-xs font-medium text-danger">{errors.consent}</p>}
          </div>
          {error && (
            <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
              {error}
            </div>
          )}
          <Button type="submit" size="lg" loading={busy} className="mt-1 w-full">
            {tr('Получить код')} <ArrowRight />
          </Button>
          <p className="text-center text-sm text-fg-muted">
            {tr('Уже есть аккаунт?')}{' '}
            <Link to="/login" className="font-semibold text-primary hover:underline">
              {tr('Войти')}
            </Link>
          </p>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="mt-6 grid gap-5 animate-rise"
          noValidate
        >
          <SentHint
            sent={sent}
            phone={d.phone}
            onFill={(c) => {
              setCode(c);
              void submit(c);
            }}
          />
          <OtpInput value={code} onChange={setCode} onComplete={(c) => void submit(c)} disabled={busy} invalid={!!error} />
          {error && (
            <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
              {error}
            </div>
          )}
          <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6} className="w-full">
            <CheckCircle2 /> {tr('Создать аккаунт')}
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
              <ArrowLeft className="size-4" /> {tr('Изменить данные')}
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
      )}
    </AuthLayout>
  );
}
