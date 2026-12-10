import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, MessageCircle, MessageSquareText, Phone, School } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/data';
import { Avatar, Badge, Card, CardBody, CardHeader, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { RELATION, scheduleLabel, STUDENT_STATUS, type Student } from '@/lib/domain';
import { age, date, phone, yearsLabel } from '@/lib/format';
import { useProgress } from '@/lib/parent';
import { Feed } from '@/pages/parent/ChildPage';
import { ProgressBody } from '@/pages/parent/ProgressPage';
import { tr } from '@/lib/i18n';

/** Mentor's view of one of own students: groups, parents to call or message, lesson history and progress. No money, no editing. */
export default function MentorStudentPage() {
  const { studentId = '' } = useParams();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['student', studentId], queryFn: () => api<Student>(`/students/${studentId}`) });

  if (q.isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data;
  const a = age(s.birthDate);
  const first = s.fullName.split(' ')[0];

  return (
    <>
      <PageHeader
        back={
          <button onClick={() => navigate(-1)} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-fg-subtle hover:text-fg">
            <ArrowLeft className="size-4" /> {tr('Назад')}
          </button>
        }
        title={
          <span className="flex items-center gap-3">
            <Avatar name={s.fullName} size={48} className="hidden sm:inline-flex" />
            {s.fullName}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={STUDENT_STATUS[s.status].tone} dot>
              {STUDENT_STATUS[s.status].label}
            </Badge>
            {a !== null && <span>{yearsLabel(a)}</span>}
            {s.school && (
              <span className="inline-flex items-center gap-1">
                <School className="size-3.5" /> {s.school}
              </span>
            )}
          </span>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Tabs defaultValue="lessons" className="min-w-0">
          <TabsList>
            <TabsTrigger value="lessons">{tr('Занятия и фидбэк')}</TabsTrigger>
            <TabsTrigger value="progress">{tr('Прогресс')}</TabsTrigger>
          </TabsList>
          <TabsContent value="lessons">
            <Feed childId={s.id} childName={first} lessonId={null} />
          </TabsContent>
          <TabsContent value="progress">
            <StudentProgress studentId={s.id} />
          </TabsContent>
        </Tabs>

        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <Card>
            <CardHeader title={tr('Группа')} icon={<CalendarDays />} />
            <CardBody className="grid gap-2.5">
              {s.enrollments.length ? (
                s.enrollments.map((e) => (
                  <div key={e.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-line p-3">
                    <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: e.group.course.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{e.group.name}</div>
                      <div className="text-[13px] text-fg-subtle">
                        {scheduleLabel(e.group.schedule)} {tr('· с')} {date(e.startDate, 'd MMM yyyy')}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState compact title={tr('Сейчас не в группе')} />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={tr('Родители')} />
            <CardBody className="grid gap-2.5">
              {s.parents.map((p) => (
                <div key={p.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-line p-3">
                  <Avatar name={p.parent.fullName} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{p.parent.fullName}</div>
                    <div className="text-[13px] text-fg-subtle">
                      {RELATION[p.relation]} · {phone(p.parent.phone)}
                    </div>
                  </div>
                  <Button variant="soft" size="icon-sm" asChild aria-label={tr('Написать: {0}', p.parent.fullName)}>
                    <Link to={`/mentor/chats?parent=${p.parentId}&child=${s.id}`}>
                      <MessageCircle />
                    </Link>
                  </Button>
                  <Button variant="soft" size="icon-sm" asChild aria-label={tr('Позвонить: {0}', p.parent.fullName)}>
                    <a href={`tel:${p.parent.phone}`}>
                      <Phone />
                    </a>
                  </Button>
                </div>
              ))}
              {!s.parents.length && <EmptyState compact title={tr('Родители не указаны')} />}
            </CardBody>
          </Card>

          {s.notes && (
            <Card>
              <CardHeader title={tr('Заметки администратора')} icon={<MessageSquareText />} />
              <CardBody className="whitespace-pre-wrap pt-3 text-sm text-fg-muted">{s.notes}</CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function StudentProgress({ studentId }: { studentId: string }) {
  const p = useProgress(studentId);
  if (p.isLoading)
    return (
      <div className="grid gap-3">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  if (p.isError || !p.data) return <ErrorState error={p.error} onRetry={() => p.refetch()} />;
  return <ProgressBody p={p.data} />;
}
