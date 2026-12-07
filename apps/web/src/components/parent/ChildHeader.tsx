import { CalendarClock, MapPin, MessageCircle } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Avatar, Card } from '@/components/ui/surface';
import { age, plural, relativeDay, time, WEEKDAYS, yearsLabel } from '@/lib/format';
import type { Child } from '@/lib/parent';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/** Pills to switch between children; hidden when there is only one. */
export function ChildSwitcher({ items, activeId, onSelect }: { items: Child[]; activeId?: string; onSelect: (id: string) => void }) {
  if (items.length < 2) return null;
  return (
    <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label={tr('Выбор ребёнка')}>
      {items.map((c) => {
        const active = c.id === activeId;
        return (
          <button
            key={c.id}
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(c.id)}
            className={cn(
              'relative flex min-h-11 shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-4 text-sm font-semibold transition-colors',
              active ? 'border-primary bg-primary-soft text-primary-soft-fg' : 'border-line bg-surface text-fg-muted hover:text-fg',
            )}
          >
            <Avatar name={c.fullName} size={32} className="ring-0" />
            {c.fullName.split(' ')[0]}
            {c.unreadFeedback > 0 && !active && (
              <span className="absolute right-1 top-1 size-2.5 rounded-full bg-danger ring-2 ring-surface" aria-label={tr('Есть новый отчёт')} />
            )}
          </button>
        );
      })}
    </div>
  );
}

function Ring({ value, color }: { value: number | null; color: string }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <div
      className="relative grid size-[72px] shrink-0 place-items-center"
      role="img"
      aria-label={value === null ? tr('Посещаемость пока не считается') : tr('Посещаемость {0}%', v)}
    >
      <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-surface-2" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          stroke={color}
          strokeDasharray={c}
          strokeDashoffset={c - (c * v) / 100}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="text-center leading-none">
        <div className="tabular text-base font-extrabold">{value === null ? '—' : `${v}%`}</div>
        <div className="mt-0.5 text-[10px] font-semibold text-fg-subtle">{tr('посещ.')}</div>
      </div>
    </div>
  );
}

const scheduleText = (slots: Child['groups'][number]['schedule']) =>
  [...slots]
    .sort((a, b) => a.weekday - b.weekday)
    .map((s) => `${WEEKDAYS[s.weekday - 1]} ${s.startTime.slice(0, 5)}`)
    .join(', ');

/** The child's card: photo, name, age, group, mentor, schedule and attendance. */
export function ChildHeader({ child }: { child: Child }) {
  const years = age(child.birthDate);
  const main = child.groups[0];
  const color = main?.courseColor ?? 'var(--color-brand-500)';
  return (
    <Card className="relative overflow-hidden p-5 sm:p-6">
      <div className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full opacity-25 blur-3xl" style={{ background: color }} aria-hidden />
      <div className="relative flex items-start gap-4">
        <Avatar name={child.fullName} size={64} className="ring-4" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold leading-tight tracking-tight">{child.fullName}</h1>
          <p className="mt-0.5 text-sm text-fg-muted">
            {[
              years !== null && yearsLabel(years),
              child.lessonsAttended > 0 && tr('{0} {1} в S7', child.lessonsAttended, plural(child.lessonsAttended, ['занятие', 'занятия', 'занятий'])),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <Ring value={child.attendancePct} color={color} />
      </div>

      {child.groups.length > 0 ? (
        <div className="relative mt-5 grid gap-2">
          {child.groups.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-bg/60 p-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: g.courseColor }} aria-hidden />
                <div className="min-w-0">
                  <div className="truncate font-bold">{g.name}</div>
                  <div className="truncate text-[13px] text-fg-subtle">
                    {scheduleText(g.schedule)}
                    {g.room && tr(' · каб. {0}', g.room)}
                  </div>
                </div>
              </div>
              {g.mentorName && (
                <div className="flex items-center gap-2">
                  <Avatar name={g.mentorName} size={32} className="ring-0" />
                  <div className="text-[13px] leading-tight">
                    <div className="font-semibold">{g.mentorName}</div>
                    <div className="text-fg-subtle">{tr('ментор')}</div>
                  </div>
                  <Button asChild size="icon-sm" variant="secondary" aria-label={tr('Написать ментору {0}', g.mentorName)}>
                    <Link to={`/parent/chats?mentor=${g.mentorId}&child=${child.id}`}>
                      <MessageCircle />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="relative mt-4 rounded-xl bg-surface-2 p-3 text-sm text-fg-muted">
          {tr('Ребёнок пока не записан в группу. Администратор свяжется с вами.')}
        </p>
      )}

      {child.nextLesson && (
        <div className="relative mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-fg-muted">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <CalendarClock className="size-4 text-primary" /> {tr('Следующее занятие:')} {relativeDay(child.nextLesson.startsAt).toLowerCase()},{' '}
            {time(child.nextLesson.startsAt)}
          </span>
          {main?.branchAddress && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4 text-fg-subtle" /> {main.branchAddress}
            </span>
          )}
        </div>
      )}
    </Card>
  );
}
