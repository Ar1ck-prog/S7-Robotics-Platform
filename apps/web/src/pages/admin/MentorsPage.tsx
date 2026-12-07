import { CalendarDays, GraduationCap, Phone, UserPlus } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { InviteUserDialog, UserActions } from '@/components/shared/UserActions';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/data';
import { Avatar, Badge, Card, Skeleton } from '@/components/ui/surface';
import { scheduleLabel } from '@/lib/domain';
import { ago, phone, plural } from '@/lib/format';
import { useGroups, useMentors } from '@/lib/queries';
import { STATUS_LABEL } from '@/lib/types';
import { tr } from '@/lib/i18n';

export default function MentorsPage() {
  const mentors = useMentors();
  const groups = useGroups();
  const [inviting, setInviting] = React.useState(false);
  const activeGroups = (groups.data?.items ?? []).filter((g) => g.status !== 'archived');

  return (
    <>
      <PageHeader
        title={tr('Менторы')}
        description={tr('Нагрузка, группы и доступ к платформе')}
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlus /> {tr('Пригласить ментора')}
          </Button>
        }
      />
      {mentors.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
      ) : mentors.isError ? (
        <ErrorState error={mentors.error} onRetry={() => mentors.refetch()} />
      ) : !mentors.data?.items.length ? (
        <Card>
          <EmptyState
            icon={<GraduationCap />}
            title={tr('Менторов пока нет')}
            description={tr('Пригласите ментора — он задаст пароль по ссылке и увидит свои группы и занятия.')}
            action={
              <Button onClick={() => setInviting(true)}>
                <UserPlus /> {tr('Пригласить ментора')}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {mentors.data.items.map((m) => {
            const own = activeGroups.filter((g) => g.mentorId === m.id);
            const students = own.reduce((s, g) => s + (g.studentsCount ?? 0), 0);
            const weekly = own.reduce((s, g) => s + g.schedule.length, 0);
            return (
              <Card key={m.id} className="flex flex-col p-5">
                <div className="flex items-start gap-3">
                  <Avatar name={m.fullName} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-bold">{m.fullName}</div>
                    <div className="text-[13px] text-fg-subtle">{phone(m.phone)}</div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <Badge size="sm" tone={m.status === 'active' ? 'success' : m.status === 'invited' ? 'warning' : 'neutral'} dot>
                        {STATUS_LABEL[m.status]}
                      </Badge>
                      {m.lastLoginAt && (
                        <span className="text-xs text-fg-subtle">
                          {tr('был(а)')} {ago(m.lastLoginAt)}
                        </span>
                      )}
                    </div>
                  </div>
                  <UserActions user={m} />
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-surface-2/60 p-3 text-center">
                  <div>
                    <div className="tabular text-lg font-extrabold">{own.length}</div>
                    <div className="text-[11px] font-semibold text-fg-subtle">{plural(own.length, ['группа', 'группы', 'групп'])}</div>
                  </div>
                  <div>
                    <div className="tabular text-lg font-extrabold">{students}</div>
                    <div className="text-[11px] font-semibold text-fg-subtle">{plural(students, ['ученик', 'ученика', 'учеников'])}</div>
                  </div>
                  <div>
                    <div className="tabular text-lg font-extrabold">{weekly}</div>
                    <div className="text-[11px] font-semibold text-fg-subtle">{tr('занятий/нед')}</div>
                  </div>
                </div>
                <div className="mt-4 grid flex-1 content-start gap-1.5">
                  {own.map((g) => (
                    <Link key={g.id} to={`/admin/groups/${g.id}`} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-surface-2">
                      <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: g.course.color }} />
                      <span className="min-w-0">
                        <span className="block font-semibold">{g.name}</span>
                        <span className="flex items-center gap-1 text-xs text-fg-subtle">
                          <CalendarDays className="size-3.5" />
                          {scheduleLabel(g.schedule)} · {g.studentsCount ?? 0} {tr('уч.')}
                        </span>
                      </span>
                    </Link>
                  ))}
                  {!own.length && <p className="px-2 text-[13px] text-fg-subtle">{tr('Групп нет — назначьте в настройках группы.')}</p>}
                </div>
                <Button variant="ghost" size="sm" className="mt-3 self-start" asChild>
                  <a href={`tel:${m.phone}`}>
                    <Phone /> {tr('Позвонить')}
                  </a>
                </Button>
              </Card>
            );
          })}
        </div>
      )}
      <InviteUserDialog open={inviting} onOpenChange={setInviting} role="MENTOR" />
    </>
  );
}
