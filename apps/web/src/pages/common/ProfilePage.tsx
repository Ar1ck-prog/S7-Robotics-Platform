import { useMutation } from '@tanstack/react-query';
import { KeyRound, Moon, Sun } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { KeyValue, PageHeader } from '@/components/ui/data';
import { Field, Input, PasswordInput, Switch } from '@/components/ui/form';
import { Avatar, Card, CardBody, CardHeader } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { useAuth, useUser } from '@/lib/auth';
import { dateTime, phone } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import { ROLE_LABEL, type User } from '@/lib/types';

export default function ProfilePage() {
  const user = useUser();
  const { setUser } = useAuth();
  const { theme, setTheme } = useTheme();
  const [fullName, setFullName] = React.useState(user.fullName);
  const [email, setEmail] = React.useState(user.email ?? '');
  const [pw, setPw] = React.useState({ current: '', next: '' });

  const save = useMutation({
    mutationFn: () => api<User>('/users/me', { method: 'PATCH', body: { fullName, email: email || undefined } }),
    onSuccess: (u) => {
      setUser(u);
      toast.success('Профиль сохранён');
    },
  });
  const changePw = useMutation({
    mutationFn: () => api('/auth/me/password', { method: 'PATCH', body: { currentPassword: pw.current, newPassword: pw.next } }),
    onSuccess: () => {
      setPw({ current: '', next: '' });
      toast.success('Пароль изменён');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Не удалось сменить пароль'),
  });

  return (
    <>
      <PageHeader title="Профиль" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid content-start gap-5">
          <Card>
            <CardBody className="flex items-center gap-4">
              <Avatar name={user.fullName} size={64} />
              <div>
                <div className="text-lg font-bold">{user.fullName}</div>
                <div className="text-sm text-fg-subtle">{ROLE_LABEL[user.role]}</div>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Личные данные" />
            <CardBody>
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate();
                }}
              >
                <Field label="ФИО" htmlFor="p-name">
                  <Input id="p-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                </Field>
                <Field label="Email" htmlFor="p-email" hint="Можно входить и по email">
                  <Input id="p-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                <div className="sm:col-span-2">
                  <Button type="submit" loading={save.isPending}>
                    Сохранить
                  </Button>
                </div>
              </form>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Смена пароля" icon={<KeyRound />} />
            <CardBody>
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  changePw.mutate();
                }}
              >
                <Field label="Текущий пароль" htmlFor="p-cur">
                  <PasswordInput id="p-cur" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
                </Field>
                <Field label="Новый пароль" htmlFor="p-new" hint="Минимум 8 символов">
                  <PasswordInput id="p-new" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Button type="submit" variant="secondary" loading={changePw.isPending} disabled={!pw.current || pw.next.length < 8}>
                    Сменить пароль
                  </Button>
                </div>
              </form>
            </CardBody>
          </Card>
        </div>
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader title="Аккаунт" />
            <CardBody className="divide-y divide-line pt-2">
              <KeyValue label="Логин">{phone(user.phone)}</KeyValue>
              <KeyValue label="Роль">{ROLE_LABEL[user.role]}</KeyValue>
              <KeyValue label="Последний вход">{dateTime(user.lastLoginAt)}</KeyValue>
              <KeyValue label="Согласие на обработку ПД">{user.consentAt ? dateTime(user.consentAt) : '—'}</KeyValue>
            </CardBody>
          </Card>
          <Card>
            <CardBody className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
                  {theme === 'dark' ? <Moon className="size-4" /> : <Sun className="size-4" />}
                </span>
                <div>
                  <div className="font-semibold">Тёмная тема</div>
                  <div className="text-[13px] text-fg-subtle">Сохраняется на этом устройстве</div>
                </div>
              </div>
              <Switch checked={theme === 'dark'} onCheckedChange={(v) => setTheme(v ? 'dark' : 'light')} aria-label="Тёмная тема" />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
