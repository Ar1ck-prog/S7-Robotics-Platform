import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, KeyRound, Moon, Send, Sun } from 'lucide-react';
import { useAuthOptions } from '@/components/auth/otp';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { KeyValue, PageHeader } from '@/components/ui/data';
import { Field, Input, PasswordInput, Switch } from '@/components/ui/form';
import { Avatar, Badge, Card, CardBody, CardHeader } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { useAuth, useUser } from '@/lib/auth';
import { dateTime, phone } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import { ROLE_LABEL, type User } from '@/lib/types';
import { LanguagePills } from '@/components/layout/LanguageSwitcher';
import { tr } from '@/lib/i18n';

export default function ProfilePage() {
  const user = useUser();
  const { setUser } = useAuth();
  const { theme, setTheme } = useTheme();
  const [fullName, setFullName] = React.useState(user.fullName);
  const [email, setEmail] = React.useState(user.email ?? '');
  const [pw, setPw] = React.useState({ current: '', next: '' });
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['auth-me'], queryFn: () => api<User & { hasPassword: boolean; telegramLinked: boolean }>('/auth/me') });
  const options = useAuthOptions();
  const hasPassword = me.data?.hasPassword ?? true;
  const linkTg = useMutation({
    mutationFn: () => api<{ url: string }>('/telegram/link', { method: 'POST' }),
    onSuccess: ({ url }) => {
      window.open(url, '_blank', 'noopener');
      toast.info(tr('Нажмите «Start» в Telegram, затем вернитесь сюда'), { duration: 8000 });
      // the bot links the chat within seconds
      setTimeout(() => qc.invalidateQueries({ queryKey: ['auth-me'] }), 8000);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Не удалось открыть Telegram')),
  });
  const unlinkTg = useMutation({
    mutationFn: () => api('/telegram/link', { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['auth-me'] }),
  });

  const save = useMutation({
    mutationFn: () => api<User>('/users/me', { method: 'PATCH', body: { fullName, email: email || undefined } }),
    onSuccess: (u) => {
      setUser(u);
      toast.success(tr('Профиль сохранён'));
    },
  });
  const changePw = useMutation({
    mutationFn: () => api('/auth/me/password', { method: 'PATCH', body: { currentPassword: hasPassword ? pw.current : undefined, newPassword: pw.next } }),
    onSuccess: () => {
      setPw({ current: '', next: '' });
      toast.success(hasPassword ? tr('Пароль изменён') : tr('Пароль задан — теперь можно входить и по паролю'));
      void qc.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Не удалось сменить пароль')),
  });

  return (
    <>
      <PageHeader title={tr('Профиль')} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <Card>
            <CardBody className="flex items-center gap-4">
              <Avatar name={user.fullName} size={64} />
              <div>
                <div className="text-lg font-bold">{user.fullName}</div>
                <div className="text-sm text-fg-subtle">
                  {ROLE_LABEL[user.role]}
                  {user.position && ` · ${user.position}`}
                </div>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={tr('Язык интерфейса')} description={tr('Сохраняется в профиле и применяется на всех устройствах.')} />
            <CardBody>
              <LanguagePills signedIn />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={tr('Личные данные')} />
            <CardBody>
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate();
                }}
              >
                <Field label={tr('ФИО')} htmlFor="p-name">
                  <Input id="p-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                </Field>
                <Field label="Email" htmlFor="p-email" hint={tr('Можно входить и по email')}>
                  <Input id="p-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                <div className="sm:col-span-2">
                  <Button type="submit" loading={save.isPending}>
                    {tr('Сохранить')}
                  </Button>
                </div>
              </form>
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title={hasPassword ? tr('Смена пароля') : tr('Задать пароль')}
              description={hasPassword ? undefined : tr('Вы входите по коду из SMS. Пароль — запасной способ входа.')}
              icon={<KeyRound />}
            />
            <CardBody>
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  changePw.mutate();
                }}
              >
                {hasPassword && (
                  <Field label={tr('Текущий пароль')} htmlFor="p-cur">
                    <PasswordInput id="p-cur" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
                  </Field>
                )}
                <Field label={tr('Новый пароль')} htmlFor="p-new" hint={tr('Минимум 8 символов')}>
                  <PasswordInput id="p-new" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Button type="submit" variant="secondary" loading={changePw.isPending} disabled={(hasPassword && !pw.current) || pw.next.length < 8}>
                    {hasPassword ? tr('Сменить пароль') : tr('Задать пароль')}
                  </Button>
                </div>
              </form>
            </CardBody>
          </Card>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <Card>
            <CardHeader title={tr('Аккаунт')} />
            <CardBody className="divide-y divide-line pt-2">
              <KeyValue label={tr('Логин')}>{phone(user.phone)}</KeyValue>
              <KeyValue label={tr('Роль')}>{ROLE_LABEL[user.role]}</KeyValue>
              <KeyValue label={tr('Последний вход')}>{dateTime(user.lastLoginAt)}</KeyValue>
              <KeyValue label={tr('Согласие на обработку ПД')}>{user.consentAt ? dateTime(user.consentAt) : '—'}</KeyValue>
            </CardBody>
          </Card>
          {options.data?.telegramBot && (
            <Card>
              <CardBody className="grid gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-xl bg-[#229ED9]/12 text-[#229ED9]">
                    <Send className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">Telegram</div>
                    <div className="text-[13px] text-fg-subtle">{tr('Коды для входа и уведомления — бесплатно и мгновенно')}</div>
                  </div>
                  {me.data?.telegramLinked && (
                    <Badge tone="success" size="sm">
                      <CheckCircle2 className="size-3" /> {tr('Подключён')}
                    </Badge>
                  )}
                </div>
                {me.data?.telegramLinked ? (
                  <Button variant="ghost" size="sm" className="justify-self-start" loading={unlinkTg.isPending} onClick={() => unlinkTg.mutate()}>
                    {tr('Отключить')}
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" className="justify-self-start" loading={linkTg.isPending} onClick={() => linkTg.mutate()}>
                    <Send /> {tr('Подключить Telegram')}
                  </Button>
                )}
              </CardBody>
            </Card>
          )}
          <Card>
            <CardBody className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
                  {theme === 'dark' ? <Moon className="size-4" /> : <Sun className="size-4" />}
                </span>
                <div>
                  <div className="font-semibold">{tr('Тёмная тема')}</div>
                  <div className="text-[13px] text-fg-subtle">{tr('Сохраняется на этом устройстве')}</div>
                </div>
              </div>
              <Switch checked={theme === 'dark'} onCheckedChange={(v) => setTheme(v ? 'dark' : 'light')} aria-label={tr('Тёмная тема')} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
