import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Info } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input, PasswordInput } from '@/components/ui/form';
import { ApiError } from '@/lib/api';
import { homeFor, useAuth } from '@/lib/auth';
import { AuthLayout } from './AuthLayout';

const schema = z.object({
  login: z.string().trim().min(3, 'Введите телефон или email'),
  password: z.string().min(1, 'Введите пароль'),
});
type Form = z.infer<typeof schema>;

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = React.useState<string | null>(null);
  const [forgot, setForgot] = React.useState(false);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema) });

  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const u = await login(v.login, v.password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : homeFor(u.role), { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Не удалось войти');
    }
  });

  return (
    <AuthLayout>
      <div className="animate-rise">
        <h1 className="text-[28px] font-extrabold tracking-tight">Вход в платформу</h1>
        <p className="mt-2 text-[15px] text-fg-muted">Войдите по номеру телефона или email.</p>
      </div>
      <form onSubmit={onSubmit} className="mt-8 grid gap-4" noValidate>
        <Field label="Телефон или email" htmlFor="login" error={formState.errors.login?.message}>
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
        <Field label="Пароль" htmlFor="password" error={formState.errors.password?.message}>
          <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!formState.errors.password} {...register('password')} />
        </Field>
        {error && (
          <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
            {error}
          </div>
        )}
        <Button type="submit" size="lg" loading={formState.isSubmitting} className="mt-2 w-full">
          Войти <ArrowRight />
        </Button>
        <button type="button" onClick={() => setForgot((f) => !f)} className="justify-self-center text-sm font-semibold text-primary hover:underline">
          Забыли пароль?
        </button>
        {forgot && (
          <div className="flex gap-3 rounded-xl bg-primary-soft p-3.5 text-sm text-primary-soft-fg animate-rise">
            <Info className="mt-0.5 size-4 shrink-0" />
            <p>Обратитесь к администратору центра — он отправит вам ссылку для нового пароля. Ссылка действует 72 часа.</p>
          </div>
        )}
      </form>
      <p className="mt-10 text-center text-xs text-fg-subtle">
        Регистрации нет: аккаунты создаёт администрация центра и отправляет приглашение.
      </p>
    </AuthLayout>
  );
}
