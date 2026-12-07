import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserPlus, UsersRound } from 'lucide-react';
import * as React from 'react';
import { AdminLimitMeter, InviteUserDialog, UserActions } from '@/components/shared/UserActions';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, ListSkeleton, PageHeader, Pagination, Segmented, Table, Td, Th, Tr } from '@/components/ui/data';
import { SearchInput } from '@/components/ui/form';
import { Avatar, Badge, Card } from '@/components/ui/surface';
import { api, type Page } from '@/lib/api';
import { ago, phone } from '@/lib/format';
import { ROLE_LABEL, STATUS_LABEL, type Role, type User, type UserStatus } from '@/lib/types';
import { tr } from '@/lib/i18n';

const STATUS_TONE: Record<UserStatus, 'success' | 'warning' | 'neutral'> = { active: 'success', invited: 'warning', blocked: 'neutral' };

export default function UsersPage() {
  const [role, setRole] = React.useState<Role | 'all'>('all');
  const [q, setQ] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [inviting, setInviting] = React.useState(false);
  React.useEffect(() => setPage(1), [role, q]);
  const users = useQuery({
    queryKey: ['users', { role, q, page }],
    queryFn: () => api<Page<User>>('/users', { query: { role: role === 'all' ? undefined : role, q, page, pageSize: 25 } }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title={tr('Пользователи')}
        description={tr('Аккаунты, приглашения и доступ')}
        actions={
          <>
            <AdminLimitMeter />
            <Button onClick={() => setInviting(true)}>
              <UserPlus /> {tr('Пригласить')}
            </Button>
          </>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center">
          <SearchInput className="sm:max-w-xs" placeholder={tr('Имя, телефон или email')} value={q} onChange={(e) => setQ(e.target.value)} />
          <Segmented
            size="sm"
            value={role}
            onChange={setRole}
            options={[
              { value: 'all', label: tr('Все') },
              { value: 'ADMIN', label: tr('Админы') },
              { value: 'MENTOR', label: tr('Менторы') },
              { value: 'PARENT', label: tr('Родители') },
            ]}
          />
        </div>
        {users.isLoading ? (
          <div className="p-5">
            <ListSkeleton rows={8} />
          </div>
        ) : users.isError ? (
          <ErrorState error={users.error} onRetry={() => users.refetch()} />
        ) : !users.data?.items.length ? (
          <EmptyState icon={<UsersRound />} title={tr('Никого не нашли')} />
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>{tr('Пользователь')}</Th>
                    <Th>{tr('Роль')}</Th>
                    <Th>{tr('Статус')}</Th>
                    <Th>{tr('Последний вход')}</Th>
                    <Th className="w-12" />
                  </tr>
                </thead>
                <tbody>
                  {users.data.items.map((u) => (
                    <Tr key={u.id}>
                      <Td>
                        <div className="flex items-center gap-3">
                          <Avatar name={u.fullName} size={36} />
                          <div className="min-w-0">
                            <div className="font-semibold">{u.fullName}</div>
                            <div className="text-xs text-fg-subtle">
                              {phone(u.phone)}
                              {u.email && ` · ${u.email}`}
                            </div>
                          </div>
                        </div>
                      </Td>
                      <Td>
                        {ROLE_LABEL[u.role]}
                        {u.position && <div className="max-w-56 truncate text-xs text-fg-subtle">{u.position}</div>}
                      </Td>
                      <Td>
                        <Badge size="sm" tone={STATUS_TONE[u.status]} dot>
                          {STATUS_LABEL[u.status]}
                        </Badge>
                      </Td>
                      <Td className="text-fg-subtle">{u.lastLoginAt ? ago(u.lastLoginAt) : '—'}</Td>
                      <Td>
                        <UserActions user={u} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {users.data.items.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={u.fullName} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{u.fullName}</div>
                    <div className="flex min-w-0 items-center gap-2 text-[13px] text-fg-subtle">
                      <span className="truncate">{u.position || ROLE_LABEL[u.role]}</span>
                      <Badge size="sm" tone={STATUS_TONE[u.status]}>
                        {STATUS_LABEL[u.status]}
                      </Badge>
                    </div>
                  </div>
                  <UserActions user={u} />
                </li>
              ))}
            </ul>
            <Pagination page={users.data.page} pageSize={users.data.pageSize} total={users.data.total} onPage={setPage} />
          </>
        )}
      </Card>
      <InviteUserDialog open={inviting} onOpenChange={setInviting} />
    </>
  );
}
