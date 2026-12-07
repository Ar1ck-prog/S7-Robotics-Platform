import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, KeyRound, MoreHorizontal, Pencil, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { Progress } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import type { InviteLink } from '@/lib/domain';
import { ROLE_LABEL, type Role, type User } from '@/lib/types';
import { InviteLinksDialog, type InviteItem } from './InviteLinks';

export const useAdminLimit = () => useQuery({ queryKey: ['admin-limit'], queryFn: () => api<{ current: number; max: number }>('/users/admin-limit') });

function useInvalidateUsers() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['users'] });
    qc.invalidateQueries({ queryKey: ['admin-limit'] });
  };
}

export function AdminLimitMeter() {
  const q = useAdminLimit();
  if (!q.data) return null;
  const { current, max } = q.data;
  const pct = Math.round((current / max) * 100);
  return (
    <div className="flex min-w-60 items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5">
      <ShieldCheck className="size-5 text-primary" />
      <div className="flex-1">
        <div className="flex justify-between gap-3 text-xs font-semibold">
          <span className="text-fg-subtle">Администраторы</span>
          <span className="tabular">
            {current} из {max}
          </span>
        </div>
        <Progress className="mt-1.5 h-1.5" value={pct} tone={current >= max ? 'warning' : 'brand'} />
      </div>
    </div>
  );
}

/** Invite a new admin / mentor / parent: creates the account and returns a one-time link to send. */
export function InviteUserDialog({ open, onOpenChange, role: fixedRole }: { open: boolean; onOpenChange: (v: boolean) => void; role?: Role }) {
  const invalidate = useInvalidateUsers();
  const limit = useAdminLimit();
  const [form, setForm] = React.useState({ role: fixedRole ?? ('MENTOR' as Role), fullName: '', position: '', phone: '', email: '' });
  const [invite, setInvite] = React.useState<InviteItem[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (open) {
      setForm({ role: fixedRole ?? 'MENTOR', fullName: '', position: '', phone: '', email: '' });
      setError(null);
    }
  }, [open, fixedRole]);
  const adminFull = form.role === 'ADMIN' && limit.data && limit.data.current >= limit.data.max;
  const m = useMutation({
    mutationFn: () =>
      api<{ user: User; invite: InviteLink }>('/users', {
        method: 'POST',
        body: { ...form, email: form.email || undefined, position: form.role === 'PARENT' ? undefined : form.position.trim() || undefined },
      }),
    onSuccess: (r) => {
      invalidate();
      onOpenChange(false);
      setInvite([{ fullName: r.user.fullName, phone: r.user.phone, url: r.invite.url, expiresAt: r.invite.expiresAt }]);
    },
    onError: (e) => setError((e as Error).message),
  });
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          title={fixedRole ? `Пригласить: ${ROLE_LABEL[fixedRole].toLowerCase()}` : 'Пригласить пользователя'}
          description="Аккаунт создастся сразу, а человек задаст пароль по одноразовой ссылке."
          footer={
            <>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Отмена
              </Button>
              <Button loading={m.isPending} disabled={!form.fullName.trim() || !form.phone.trim() || !!adminFull} onClick={() => m.mutate()}>
                <UserPlus /> Создать и получить ссылку
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            {!fixedRole && (
              <Field label="Роль" htmlFor="u-role">
                <NativeSelect id="u-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                  <option value="MENTOR">Ментор</option>
                  <option value="ADMIN">Администратор</option>
                  <option value="PARENT">Родитель</option>
                </NativeSelect>
              </Field>
            )}
            {adminFull && (
              <div className="rounded-xl bg-warning-soft px-3.5 py-3 text-sm font-medium text-warning">
                Достигнут лимит администраторов ({limit.data?.max}). Заблокируйте неактивного админа или увеличьте лимит в настройках.
              </div>
            )}
            <Field label="ФИО" htmlFor="u-name" required>
              <Input id="u-name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoFocus />
            </Field>
            {form.role !== 'PARENT' && (
              <Field label="Должность" htmlFor="u-position" hint="Видна рядом с именем: «Партнёр», «Ментор LEGO»…">
                <Input id="u-position" value={form.position} maxLength={120} onChange={(e) => setForm({ ...form, position: e.target.value })} />
              </Field>
            )}
            <Field label="Телефон" htmlFor="u-phone" required hint="Это логин для входа">
              <Input
                id="u-phone"
                inputMode="tel"
                placeholder="+7 701 123 45 67"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </Field>
            <Field label="Email" htmlFor="u-email">
              <Input id="u-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            {error && (
              <div role="alert" className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
                {error}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <InviteLinksDialog items={invite} onClose={() => setInvite([])} title="Отправьте приглашение" />
    </>
  );
}

function EditUserDialog({ user, open, onOpenChange }: { user: User; open: boolean; onOpenChange: (v: boolean) => void }) {
  const invalidate = useInvalidateUsers();
  const initial = () => ({ fullName: user.fullName, position: user.position ?? '', phone: user.phone, email: user.email ?? '' });
  const [form, setForm] = React.useState(initial);
  React.useEffect(() => {
    if (open) setForm(initial());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user]);
  const m = useMutation({
    mutationFn: () => api(`/users/${user.id}`, { method: 'PATCH', body: { ...form, email: form.email || undefined, position: form.position.trim() || null } }),
    onSuccess: () => {
      invalidate();
      onOpenChange(false);
      toast.success('Сохранено');
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Данные пользователя"
        footer={
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            Сохранить
          </Button>
        }
      >
        <div className="grid gap-4">
          <Field label="ФИО">
            <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </Field>
          {user.role !== 'PARENT' && (
            <Field label="Должность">
              <Input value={form.position} maxLength={120} onChange={(e) => setForm({ ...form, position: e.target.value })} />
            </Field>
          )}
          <Field label="Телефон">
            <Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Row menu: link, edit, block/unblock, delete. */
export function UserActions({ user }: { user: User }) {
  const me = useUser();
  const invalidate = useInvalidateUsers();
  const [invite, setInvite] = React.useState<InviteItem[]>([]);
  const [editing, setEditing] = React.useState(false);
  const [confirm, setConfirm] = React.useState<'block' | 'delete' | null>(null);
  const link = useMutation({
    mutationFn: () => api<InviteLink>(`/users/${user.id}/${user.status === 'invited' ? 'invite' : 'reset-password'}`, { method: 'POST' }),
    onSuccess: (r) =>
      setInvite([{ fullName: user.fullName, phone: user.phone, url: r.url, expiresAt: r.expiresAt, purpose: user.status === 'invited' ? 'invite' : 'reset' }]),
  });
  const status = useMutation({
    mutationFn: (action: 'block' | 'unblock' | 'delete') =>
      api(action === 'delete' ? `/users/${user.id}` : `/users/${user.id}/${action}`, { method: action === 'delete' ? 'DELETE' : 'POST' }),
    onSuccess: (_r, action) => {
      invalidate();
      setConfirm(null);
      toast.success(action === 'block' ? 'Доступ закрыт, все сеансы завершены' : action === 'unblock' ? 'Доступ восстановлен' : 'Пользователь удалён');
    },
  });
  const self = me?.id === user.id;
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Действия: ${user.fullName}`}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent>
          {user.status !== 'blocked' && (
            <MenuItem onSelect={() => link.mutate()}>
              <KeyRound /> {user.status === 'invited' ? 'Новая ссылка-приглашение' : 'Ссылка для сброса пароля'}
            </MenuItem>
          )}
          <MenuItem onSelect={() => setEditing(true)}>
            <Pencil /> Изменить данные
          </MenuItem>
          {!self && (
            <>
              <MenuSeparator />
              {user.status === 'blocked' ? (
                <MenuItem onSelect={() => status.mutate('unblock')}>
                  <ShieldCheck /> Разблокировать
                </MenuItem>
              ) : (
                <MenuItem danger onSelect={() => setConfirm('block')}>
                  <Ban /> Заблокировать
                </MenuItem>
              )}
              <MenuItem danger onSelect={() => setConfirm('delete')}>
                <Trash2 /> Удалить
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      <InviteLinksDialog items={invite} onClose={() => setInvite([])} />
      <EditUserDialog user={user} open={editing} onOpenChange={setEditing} />
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === 'delete' ? `Удалить ${user.fullName}?` : `Заблокировать ${user.fullName}?`}
        description={
          confirm === 'delete'
            ? 'Аккаунт будет удалён, история действий в журнале сохранится. Восстановить сможет только разработчик.'
            : 'Все активные сеансы завершатся сразу. Разблокировать можно в любой момент.'
        }
        confirmText={confirm === 'delete' ? 'Удалить' : 'Заблокировать'}
        tone="danger"
        loading={status.isPending}
        onConfirm={() => confirm && status.mutate(confirm)}
      />
    </>
  );
}
