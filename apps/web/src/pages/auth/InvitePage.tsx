import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Link2Off, ShieldCheck } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/data';
import { formatPhoneInput, PhoneInput, phoneComplete } from '@/components/auth/otp';
import { Checkbox, Field, Input, PasswordInput } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { homeFor, useAuth } from '@/lib/auth';
import { phone } from '@/lib/format';
import { ROLE_LABEL, type Role, type User } from '@/lib/types';
import { AuthLayout } from './AuthLayout';
import { tr } from '@/lib/i18n';

interface InviteInfo {
  purpose: 'invite' | 'reset';
  fullName: string;
  role: Role;
  /** null while the account has a placeholder number */
  phone: string | null;
  email?: string | null;
  /** the person must enter their own number (it becomes the login) */
  needsPhone?: boolean;
  expiresAt: string;
  requiresConsent: boolean;
}

const schema = z
  .object({
    password: z.string().min(8, tr('Минимум 8 символов')),
    confirm: z.string(),
    consent: z.boolean().optional(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: tr('Пароли не совпадают') });
type Form = z.infer<typeof schema>;

function strength(p: string) {
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[A-ZА-Я]/.test(p) && /[a-zа-я]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^\w\s]/.test(p)) s++;
  return Math.min(4, s);
}

export function InvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { acceptSession } = useAuth();
  const [error, setError] = React.useState<string | null>(null);
  const info = useQuery({ queryKey: ['invite', token], queryFn: () => api<InviteInfo>(`/auth/invite/${token}`), retry: false });
  const { register, handleSubmit, formState, watch, setValue } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { consent: false } });
  const pw = watch('password') ?? '';
  const consent = watch('consent');
  const s = strength(pw);
  const [tel, setTel] = React.useState('');
  const [email, setEmail] = React.useState('');
  const isInvite = info.data?.purpose === 'invite';
  React.useEffect(() => {
    if (!info.data) return;
    setTel(info.data.phone ? formatPhoneInput(info.data.phone) : '');
    setEmail(info.data.email ?? '');
  }, [info.data]);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    if (info.data?.requiresConsent && !v.consent) {
      setError(tr('Отметьте согласие на обработку персональных данных'));
      return;
    }
    if (isInvite && !phoneComplete(tel)) {
      setError(tr('Укажите свой номер телефона — он будет логином'));
      return;
    }
    try {
      const res = await api<{ accessToken: string; user: User }>(`/auth/invite/${token}/accept`, {
        method: 'POST',
        body: { password: v.password, consent: v.consent, ...(isInvite ? { phone: tel, email: email.trim() || null } : {}) },
      });
      acceptSession(res);
      navigate(homeFor(res.user.role), { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr('Не удалось сохранить пароль'));
    }
  });

  return (
    <AuthLayout>
      {info.isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="mt-6 h-11" />
          <Skeleton className="h-11" />
        </div>
      ) : info.isError ? (
        <EmptyState
          icon={<Link2Off className="text-danger" />}
          title={tr('Ссылка недействительна')}
          description={(info.error as Error).message}
          action={
            <Button variant="secondary" asChild>
              <Link to="/login">{tr('Перейти ко входу')}</Link>
            </Button>
          }
        />
      ) : (
        info.data && (
          <>
            <div className="animate-rise">
              <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary-soft-fg">
                <ShieldCheck className="size-3.5" />
                {info.data.purpose === 'invite' ? tr('Приглашение · {0}', ROLE_LABEL[info.data.role]) : tr('Восстановление пароля')}
              </div>
              <h1 className="text-[28px] font-extrabold tracking-tight">
                {info.data.purpose === 'invite' ? tr('Здравствуйте, {0}!', info.data.fullName.split(' ')[0]) : tr('Новый пароль')}
              </h1>
              <p className="mt-2 text-[15px] text-fg-muted">
                {info.data.purpose === 'invite' ? (
                  tr('Проверьте свой телефон и почту и придумайте пароль — так вы активируете аккаунт.')
                ) : (
                  <>
                    {tr('Задайте новый пароль для входа.')} {tr('Логин —')} <span className="font-semibold text-fg">{phone(info.data.phone)}</span>.
                  </>
                )}
              </p>
            </div>
            <form onSubmit={onSubmit} className="mt-8 grid gap-4" noValidate>
              {isInvite && (
                <>
                  <Field label={tr('Ваш телефон')} htmlFor="tel" hint={tr('Это ваш логин. Пароль восстанавливается по нему.')} required>
                    <PhoneInput id="tel" value={tel} onValueChange={setTel} autoFocus={!!info.data.needsPhone} />
                  </Field>
                  <Field label={tr('Email')} htmlFor="email" hint={tr('Необязательно: можно входить и по нему')}>
                    <Input id="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@mail.kz" />
                  </Field>
                </>
              )}
              <Field label={tr('Пароль')} htmlFor="pw" error={formState.errors.password?.message}>
                <PasswordInput id="pw" autoComplete="new-password" autoFocus={!info.data.needsPhone} aria-invalid={!!formState.errors.password} {...register('password')} />
                <div className="mt-1 grid grid-cols-4 gap-1" aria-hidden>
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={`h-1 rounded-full transition-colors ${i < s ? (s <= 1 ? 'bg-danger' : s === 2 ? 'bg-warning' : 'bg-success') : 'bg-line'}`}
                    />
                  ))}
                </div>
              </Field>
              <Field label={tr('Повторите пароль')} htmlFor="pw2" error={formState.errors.confirm?.message}>
                <PasswordInput id="pw2" autoComplete="new-password" aria-invalid={!!formState.errors.confirm} {...register('confirm')} />
              </Field>
              {info.data.requiresConsent && (
                <label className="flex cursor-pointer gap-3 rounded-xl border border-line bg-surface p-3.5 text-sm leading-relaxed">
                  <Checkbox checked={!!consent} onCheckedChange={(v) => setValue('consent', v === true)} className="mt-0.5" />
                  <span className="text-fg-muted">
                    {tr(
                      'Даю согласие на сбор и обработку моих персональных данных и данных моего ребёнка в соответствии с Законом РК «О персональных данных и их защите».',
                    )}
                  </span>
                </label>
              )}
              {error && (
                <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
                  {error}
                </div>
              )}
              <Button type="submit" size="lg" className="mt-2 w-full" loading={formState.isSubmitting}>
                {info.data.purpose === 'invite' ? tr('Активировать аккаунт') : tr('Сохранить пароль')} <ArrowRight />
              </Button>
            </form>
          </>
        )
      )}
    </AuthLayout>
  );
}
