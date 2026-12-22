import { CalendarX2, ChevronLeft, ChevronRight, Clock, MapPin, Repeat2 } from 'lucide-react';
import * as React from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { AttendanceSection } from '@/components/lesson/AttendanceSection';
import { FeedbackSection } from '@/components/lesson/FeedbackSection';
import { LessonMethodology } from '@/components/lesson/LessonMethodology';
import { ProgramPicker } from '@/components/lesson/ProgramPicker';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/data';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { ADMIN_ROLES, useUser } from '@/lib/auth';
import { useDay, useWorkspace } from '@/lib/classwork';
import { Trials } from './Trials';
import { dayKz } from '@/components/shared/TrialFields';
import { relativeDay, time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const SECTIONS = [
  { id: 'attendance', label: tr('Посещаемость') },
  { id: 'methodology', label: tr('Методика') },
  { id: 'feedback', label: tr('Фидбэк') },
] as const;

/**
 * Mentor's lesson screen (spec 5.2): one page top to bottom — group, attendance, methodology, feedback.
 * /mentor/lesson without id opens the current or next lesson of today.
 */
export default function LessonPage() {
  const { lessonId } = useParams();
  const user = useUser();
  const base = ADMIN_ROLES.includes(user.role) ? '/admin/lessons' : '/mentor/lesson';
  if (!lessonId) return <PickToday base={base} />;
  return <Lesson key={lessonId} lessonId={lessonId} base={base} />;
}

function PickToday({ base }: { base: string }) {
  const day = useDay();
  if (day.isLoading) return <LessonSkeleton />;
  if (day.isError) return <ErrorState error={day.error} onRetry={() => day.refetch()} />;
  const lessons = (day.data?.lessons ?? []).filter((l) => l.status !== 'cancelled');
  // current lesson, otherwise the next one, otherwise the last of the day
  const now = Date.now();
  const pick = lessons.find((l) => new Date(l.endsAt).getTime() > now) ?? lessons.at(-1);
  if (pick) return <Navigate to={`${base}/${pick.id}`} replace />;
  return (
    <Card>
      <EmptyState
        icon={<CalendarX2 />}
        title={tr('Сегодня занятий нет')}
        description={tr('Ближайшие уроки — в расписании.')}
        action={
          <Button asChild variant="secondary">
            <Link to="/mentor/schedule">{tr('Открыть расписание')}</Link>
          </Button>
        }
      />
    </Card>
  );
}

function Lesson({ lessonId, base }: { lessonId: string; base: string }) {
  const ws = useWorkspace(lessonId);
  const navigate = useNavigate();
  const lessonDate = ws.data ? new Date(ws.data.lesson.startsAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Almaty' }) : undefined;
  const day = useDay(lessonDate);
  const [active, setActive] = React.useState<string>('attendance');

  // highlight the section in view
  React.useEffect(() => {
    if (!ws.data) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-120px 0px -55% 0px' },
    );
    SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) obs.observe(el);
    });
    return () => obs.disconnect();
  }, [ws.data]);

  // «Методика недели» opens the lesson right at the methodology
  const loaded = !!ws.data;
  React.useEffect(() => {
    if (loaded && window.location.hash === '#methodology') document.getElementById('methodology')?.scrollIntoView();
  }, [loaded]);

  if (ws.isLoading) return <LessonSkeleton />;
  if (ws.isError || !ws.data) return <ErrorState error={ws.error} onRetry={() => ws.refetch()} />;
  const { lesson, group, nav } = ws.data;
  const topic = ws.data.methodology.state === 'open' ? ws.data.methodology.lesson.topic : null;
  const siblings = (day.data?.lessons ?? []).filter((l) => l.status !== 'cancelled');

  return (
    <div className="mx-auto max-w-3xl">
      {/* header */}
      <div className="animate-rise">
        <div className="mb-2 flex items-center justify-between gap-2">
          <Link
            to={base.startsWith('/admin') ? '/admin/schedule' : '/mentor'}
            className="inline-flex items-center gap-1 text-sm font-semibold text-fg-muted hover:text-fg"
          >
            <ChevronLeft className="size-4" /> {base.startsWith('/admin') ? tr('Расписание') : tr('Сегодня')}
          </Link>
          <div className="flex gap-1">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={tr('Предыдущее занятие группы')}
              disabled={!nav.prev}
              onClick={() => nav.prev && navigate(`${base}/${nav.prev}`)}
            >
              <ChevronLeft />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={tr('Следующее занятие группы')}
              disabled={!nav.next}
              onClick={() => nav.next && navigate(`${base}/${nav.next}`)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <span className="mt-1.5 h-10 w-1.5 shrink-0 rounded-full" style={{ background: group.courseColor }} aria-hidden />
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: group.courseColor }}>
              {group.courseName}
              {lesson.programNumber && tr(' · урок {0}', lesson.programNumber)}
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">{group.name}</h1>
            {topic && <p className="mt-0.5 text-[15px] font-medium text-fg-muted">{topic}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-fg-muted">
              <span className="tabular inline-flex items-center gap-1.5">
                <Clock className="size-4 text-fg-subtle" /> {relativeDay(lesson.startsAt)}, {time(lesson.startsAt)}–{time(lesson.endsAt)}
              </span>
              {(group.branchName || lesson.room) && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-4 text-fg-subtle" /> {[group.branchName, lesson.room && tr('каб. {0}', lesson.room)].filter(Boolean).join(' · ')}
                </span>
              )}
              {lesson.substitution && (
                <Badge tone="warning" size="sm">
                  <Repeat2 /> {tr('Замена ·')} {lesson.mentorName}
                </Badge>
              )}
              {lesson.status === 'cancelled' && (
                <Badge tone="danger">
                  {tr('Отменено')}
                  {lesson.cancelReason ? `: ${lesson.cancelReason}` : ''}
                </Badge>
              )}
            </div>
          </div>
        </div>


        {siblings.length > 1 && (
          <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" aria-label={tr('Другие занятия этого дня')}>
            {siblings.map((l) => (
              <Link
                key={l.id}
                to={`${base}/${l.id}`}
                className={cn(
                  'flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition-colors',
                  l.id === lesson.id ? 'border-primary bg-primary-soft text-primary-soft-fg' : 'border-line bg-surface text-fg-muted hover:text-fg',
                )}
              >
                <span className="tabular">{time(l.startsAt)}</span>
                <span className="max-w-40 truncate">{l.groupName}</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* section switcher */}
      <nav
        className="sticky top-14 z-20 -mx-4 mt-4 border-b border-line bg-bg/90 px-4 py-2 backdrop-blur-md sm:mx-0 sm:rounded-xl sm:border sm:px-1.5 lg:top-[68px]"
        aria-label={tr('Разделы урока')}
      >
        <div className="grid grid-cols-3 gap-1">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className={cn(
                'rounded-lg py-2 text-center text-[13px] font-semibold transition-colors',
                active === s.id ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle hover:text-fg',
              )}
            >
              {s.label}
            </a>
          ))}
        </div>
      </nav>

      <div className="mt-4 grid grid-cols-1 gap-8 pb-6">
        <section id="attendance" className="scroll-mt-32">
          {base==='/mentor/lesson'&&<Trials from={dayKz(Date.parse(lesson.startsAt))} to={dayKz(Date.parse(lesson.startsAt))} lessonId={lessonId}/>}
          <AttendanceSection ws={ws.data} />
        </section>
        <section id="methodology" className="scroll-mt-32">
          <h2 className="mb-3 text-lg font-bold">{tr('Методика урока')}</h2>
          <div className="grid grid-cols-1 gap-4">
            <ProgramPicker lessonId={lesson.id} />
            <LessonMethodology state={ws.data.methodology} lessonId={lesson.id} />
          </div>
        </section>
        <section id="feedback" className="scroll-mt-32">
          <h2 className="mb-3 text-lg font-bold">{tr('Фидбэк')}</h2>
          <FeedbackSection key={`${lesson.id}-${ws.data.feedback.sentAt ?? ''}`} ws={ws.data} />
        </section>
      </div>
    </div>
  );
}

function LessonSkeleton() {
  return (
    <div className="mx-auto grid max-w-3xl gap-4" aria-busy>
      <Skeleton className="h-6 w-28" />
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-11 rounded-xl" />
      <Skeleton className="h-80 rounded-2xl" />
      <Skeleton className="h-60 rounded-2xl" />
    </div>
  );
}
