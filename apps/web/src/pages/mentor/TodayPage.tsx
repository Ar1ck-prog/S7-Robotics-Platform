import { ArrowRight, BookOpen, CalendarDays, Check, CheckCircle2, Clock, Lock, MapPin, Repeat2, Send, Users } from 'lucide-react';
import { Link } from 'react-router';
import { TrialList,useTrialDays } from './Trials';
import { dayKz } from '@/components/shared/TrialFields';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/data';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { useUser } from '@/lib/auth';
import { type DayLesson, useAttendanceSync, useDay, useWeek } from '@/lib/classwork';
import { date, plural, relativeDay, time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? tr('Доброй ночи') : h < 12 ? tr('Доброе утро') : h < 18 ? tr('Добрый день') : tr('Добрый вечер');
};

const tomorrow = () => new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Almaty' });

/** Mentor home: today's lessons, the current one first — one tap to the lesson screen. */
export default function TodayPage() {
  const user = useUser();
  const day = useDay();
  const trials=useTrialDays();
  const hasTrial=trials.data?.some(t=>dayKz(Date.parse(t.startsAt))===dayKz());
  const next = useDay(tomorrow());
  const week = useWeek();
  useAttendanceSync(); // sends marks left offline
  const lessons = day.data?.lessons ?? [];
  const now = Date.now();
  const active = lessons.filter((l) => l.status !== 'cancelled');
  const weekly = (week.data?.lessons ?? []).filter((w) => !lessons.some((l) => l.id === w.id));
  const current = active.find((l) => new Date(l.endsAt).getTime() > now);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 animate-rise">
        <p className="text-sm font-semibold text-fg-subtle first-letter:uppercase">{date(new Date(), 'EEEE, d MMMM')}</p>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">
          {greeting()}, {user.fullName.split(' ')[0]}!
        </h1>
        {day.data && (
          <p className="mt-1 text-[15px] text-fg-muted">
            {active.length ? tr('Сегодня {0} {1}', active.length, plural(active.length, ['занятие', 'занятия', 'занятий'])) : hasTrial?'Сегодня есть пробный урок':tr('Сегодня занятий нет')}
          </p>
        )}
      </div>

      {weekly.length > 0 && (
        <section className="mb-6 grid gap-3">
          {weekly.map((l) => (
            <WeekCard key={l.id} l={l} />
          ))}
        </section>
      )}
      <TrialList rows={trials.data} failed={trials.isError} retry={trials.refetch}/>
      {day.isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      ) : day.isError ? (
        <ErrorState error={day.error} onRetry={() => day.refetch()} />
      ) : !lessons.length && hasTrial ? null : !lessons.length ? (
        <Card>
          <EmptyState
            icon={<CalendarDays />}
            title={tr('Свободный день')}
            description={tr('Занятий сегодня нет. Загляните в расписание на неделю.')}
            action={
              <Button asChild variant="secondary">
                <Link to="/mentor/schedule">{tr('Расписание')}</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3">
          {current && <Hero l={current} />}
          {lessons
            .filter((l) => l.id !== current?.id)
            .map((l) => (
              <LessonRow key={l.id} l={l} />
            ))}
        </div>
      )}

      {next.data && next.data.lessons.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-fg-subtle">{tr('Завтра')}</h2>
          <div className="grid gap-2">
            {next.data.lessons.map((l) => (
              <LessonRow key={l.id} l={l} compact />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** The lesson open this week: reachable on any day, not only on the day of the session. */
function WeekCard({ l }: { l: DayLesson }) {
  return (
    <Link
      to={`/mentor/lesson/${l.id}#methodology`}
      className="group block rounded-2xl bg-brand-950 p-5 text-white shadow-pop transition-transform active:scale-[0.99] sm:p-6"
    >
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-200">
        <BookOpen className="size-4" /> {tr('Методика недели')}
      </div>
      <h2 className="mt-2 text-2xl font-extrabold tracking-tight">
        {tr('Урок {0}', l.programNumber ?? '')}
        {l.topic && ` · ${l.topic}`}
      </h2>
      <p className="mt-0.5 text-[15px] text-brand-100/80">{l.groupName}</p>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[13px] text-brand-100/70">{tr('Следующий урок открывается в субботу в 8:00')}</span>
        <span className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-brand-950 transition-transform group-hover:translate-x-0.5">
          {tr('Открыть методику')} <ArrowRight className="size-4" />
        </span>
      </div>
    </Link>
  );
}

function Hero({ l }: { l: DayLesson }) {
  const started = Date.now() >= new Date(l.startsAt).getTime();
  const locked = Date.now() < new Date(l.methodologyAt).getTime();
  return (
    <Link
      to={`/mentor/lesson/${l.id}`}
      className="group relative block overflow-hidden rounded-2xl bg-brand-950 p-5 text-white shadow-pop transition-transform active:scale-[0.99] sm:p-6"
    >
      <div className="absolute -right-16 -top-20 size-64 rounded-full blur-3xl" style={{ background: `${l.courseColor}55` }} aria-hidden />
      <div className="relative">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-200">
          <span className={cn('size-2 rounded-full', started ? 'animate-pulse bg-success' : 'bg-brand-300')} />
          {started ? tr('Идёт сейчас') : tr('Далее в {0}', time(l.startsAt))}
        </div>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight">{l.groupName}</h2>
        <p className="mt-0.5 text-[15px] text-brand-100/80">
          {l.courseName}
          {l.programNumber && tr(' · урок {0}', l.programNumber)}
          {l.topic && ` · ${l.topic}`}
        </p>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-brand-100/80">
          <span className="tabular inline-flex items-center gap-1.5">
            <Clock className="size-4" /> {time(l.startsAt)}–{time(l.endsAt)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Users className="size-4" /> {l.studentsCount} {plural(l.studentsCount, ['ученик', 'ученика', 'учеников'])}
          </span>
          {l.room && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4" /> {tr('каб.')} {l.room}
            </span>
          )}
          {l.substitution && (
            <span className="inline-flex items-center gap-1.5 text-warning">
              <Repeat2 className="size-4" /> {tr('замена')}
            </span>
          )}
        </div>
        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="text-[13px] text-brand-100/70">
            {locked ? (
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3.5" /> {tr('методика откроется в')} {time(l.methodologyAt)}
              </span>
            ) : l.markedCount ? (
              tr('Отмечено {0} из {1}', l.markedCount, l.studentsCount)
            ) : (
              tr('Посещаемость не отмечена')
            )}
          </span>
          <span className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-brand-950 transition-transform group-hover:translate-x-0.5">
            {tr('Открыть урок')} <ArrowRight className="size-4" />
          </span>
        </div>
      </div>
    </Link>
  );
}

function LessonRow({ l, compact }: { l: DayLesson; compact?: boolean }) {
  const ended = Date.now() > new Date(l.endsAt).getTime();
  const cancelled = l.status === 'cancelled';
  const locked = Date.now() < new Date(l.methodologyAt).getTime();
  return (
    <Link to={`/mentor/lesson/${l.id}`} className={cn('block', cancelled && 'pointer-events-none')}>
      <Card className={cn('flex items-center gap-4 p-4 transition-shadow hover:shadow-pop', cancelled && 'opacity-60')}>
        <div className="tabular w-14 shrink-0 text-center">
          <div className="text-lg font-extrabold leading-none">{time(l.startsAt)}</div>
          <div className="mt-1 text-xs text-fg-subtle">{time(l.endsAt)}</div>
        </div>
        <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: l.courseColor }} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">{l.groupName}</div>
          <div className="truncate text-[13px] text-fg-subtle">
            {l.programNumber ? tr('Урок {0}', l.programNumber) : l.courseName}
            {l.topic && ` · ${l.topic}`}
          </div>
          {!compact && !cancelled && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {l.markedCount > 0 ? (
                <Badge size="sm" tone="success">
                  <Check /> {l.presentCount}/{l.studentsCount} {tr('пришли')}
                </Badge>
              ) : ended ? (
                <Badge size="sm" tone="danger">
                  {tr('Нет посещаемости')}
                </Badge>
              ) : null}
              {l.feedbackSentAt ? (
                <Badge size="sm" tone="success">
                  <Send /> {tr('Фидбэк отправлен')}
                </Badge>
              ) : ended ? (
                <Badge size="sm" tone="warning">
                  {tr('Фидбэк не отправлен')}
                </Badge>
              ) : null}
              {l.substitution && (
                <Badge size="sm" tone="warning">
                  <Repeat2 /> {tr('Замена')}
                </Badge>
              )}
            </div>
          )}
          {compact && locked && (
            <div className="mt-1 inline-flex items-center gap-1 text-xs text-fg-subtle">
              <Lock className="size-3" /> {tr('методика')} {relativeDay(l.methodologyAt).toLowerCase()} {tr('в')} {time(l.methodologyAt)}
            </div>
          )}
        </div>
        {cancelled ? (
          <Badge tone="danger">{tr('Отменено')}</Badge>
        ) : l.feedbackSentAt ? (
          <CheckCircle2 className="size-5 shrink-0 text-success" aria-label={tr('Готово')} />
        ) : !locked && !compact ? (
          <BookOpen className="size-5 shrink-0 text-fg-subtle" aria-label={tr('Методика открыта')} />
        ) : (
          <ArrowRight className="size-5 shrink-0 text-fg-subtle" />
        )}
      </Card>
    </Link>
  );
}
