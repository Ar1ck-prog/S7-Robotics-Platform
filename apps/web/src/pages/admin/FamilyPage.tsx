import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, KeyRound, Mail, Phone, UserPlus, UsersRound } from 'lucide-react';
import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { InviteLinksDialog, type InviteItem } from '@/components/shared/InviteLinks';
import { CreateStudentDialog } from '@/components/shared/StudentForm';
import { UserActions } from '@/components/shared/UserActions';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, KeyValue, PageHeader } from '@/components/ui/data';
import { Avatar, Badge, Card, CardBody, CardHeader, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { scheduleLabel, STUDENT_STATUS, type InviteLink, type MiniUser, type Student } from '@/lib/domain';
import { age, dateTime, phone, yearsLabel } from '@/lib/format';
import { STATUS_LABEL, type User } from '@/lib/types';
import { tr } from '@/lib/i18n';

interface Family {
  parent: User & { lastLoginAt?: string | null; consentAt?: string | null };
  children: Student[];
  coParents: MiniUser[];
}

export default function FamilyPage() {
  const { parentId = '' } = useParams();
  const q = useQuery({ queryKey: ['family', parentId], queryFn: () => api<Family>(`/families/${parentId}`) });
  const [invites, setInvites] = React.useState<InviteItem[]>([]);
  const [adding, setAdding] = React.useState(false);
  const navigate = useNavigate();
  const link = useMutation({
    mutationFn: (u: MiniUser) => api<InviteLink>(`/users/${u.id}/${u.status === 'active' ? 'reset-password' : 'invite'}`, { method: 'POST' }),
    onSuccess: (r, u) =>
      setInvites([{ fullName: u.fullName, phone: u.phone, url: r.url, expiresAt: r.expiresAt, purpose: u.status === 'active' ? 'reset' : 'invite' }]),
  });

  if (q.isLoading) return <Skeleton className="h-60 rounded-2xl" />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { parent, children, coParents } = q.data;

  return (
    <>
      <PageHeader
        back={
          <Link to="/admin/students" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-fg-subtle hover:text-fg">
            <ArrowLeft className="size-4" /> {tr('Ученики и семьи')}
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            <Avatar name={parent.fullName} size={48} className="hidden sm:inline-flex" />
            {parent.fullName}
          </span>
        }
        description={tr('Карточка семьи')}
        actions={
          <>
            <Button variant="secondary" asChild>
              <a href={`tel:${parent.phone}`}>
                <Phone /> {tr('Позвонить')}
              </a>
            </Button>
            <Button variant="secondary" loading={link.isPending} onClick={() => link.mutate(parent)}>
              <KeyRound /> {parent.status === 'active' ? tr('Сброс пароля') : tr('Приглашение')}
            </Button>
            <UserActions user={parent} onChanged={(a) => (a === 'delete' ? navigate('/admin/students') : q.refetch())} />
          </>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">
              {tr('Дети ·')} {children.length}
            </h2>
            <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
              <UserPlus /> {tr('Новый ученик')}
            </Button>
          </div>
          {children.map((c) => {
            const a = age(c.birthDate);
            return (
              <Card key={c.id} className="transition-shadow hover:shadow-pop">
                <Link to={`/admin/students/${c.id}`} className="block p-5">
                  <div className="flex items-center gap-3">
                    <Avatar name={c.fullName} size={44} />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">{c.fullName}</div>
                      <div className="text-[13px] text-fg-subtle">{a !== null ? yearsLabel(a) : tr('возраст не указан')}</div>
                    </div>
                    <Badge tone={STUDENT_STATUS[c.status].tone} dot>
                      {STUDENT_STATUS[c.status].label}
                    </Badge>
                  </div>
                  {c.enrollments.length > 0 && (
                    <div className="mt-4 grid gap-2">
                      {c.enrollments.map((e) => (
                        <div
                          key={e.id}
                          className="flex items-center gap-2.5 rounded-xl border px-3 py-2 text-[13px]"
                          style={{ borderColor: e.group.course.color, backgroundColor: e.group.course.color + '2E' }}
                        >
                          <span className="size-2.5 rounded-full" style={{ background: e.group.course.color }} />
                          <span className="font-semibold">{e.group.name}</span>
                          <span className="text-fg-subtle">· {scheduleLabel(e.group.schedule)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Link>
              </Card>
            );
          })}
          {!children.length && <EmptyState icon={<UsersRound />} title={tr('Нет привязанных детей')} />}
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <Card>
            <CardHeader title={tr('Аккаунт')} />
            <CardBody className="divide-y divide-line">
              <KeyValue label={tr('Телефон')}>{phone(parent.phone)}</KeyValue>
              {parent.email && (
                <KeyValue label="Email">
                  <a className="inline-flex items-center gap-1 hover:text-primary" href={`mailto:${parent.email}`}>
                    <Mail className="size-3.5" /> {parent.email}
                  </a>
                </KeyValue>
              )}
              <KeyValue label={tr('Статус')}>
                <Badge size="sm" tone={parent.status === 'active' ? 'success' : parent.status === 'invited' ? 'warning' : 'neutral'}>
                  {STATUS_LABEL[parent.status]}
                </Badge>
              </KeyValue>
              <KeyValue label={tr('Последний вход')}>{parent.lastLoginAt ? dateTime(parent.lastLoginAt) : tr('ещё не входил')}</KeyValue>
              <KeyValue label={tr('Согласие на обработку ПД')}>{parent.consentAt ? dateTime(parent.consentAt) : '—'}</KeyValue>
            </CardBody>
          </Card>
          {coParents.length > 0 && (
            <Card>
              <CardHeader title={tr('Второй родитель')} />
              <CardBody className="grid gap-2">
                {coParents.map((p) => (
                  <Link key={p.id} to={`/admin/families/${p.id}`} className="flex items-center gap-3 rounded-xl p-2 hover:bg-surface-2">
                    <Avatar name={p.fullName} size={36} />
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{p.fullName}</div>
                      <div className="text-[13px] text-fg-subtle">{phone(p.phone)}</div>
                    </div>
                  </Link>
                ))}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
      <InviteLinksDialog items={invites} onClose={() => setInvites([])} />
      <CreateStudentDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}
