import { BookOpen, ChevronDown, Clock3, Home, MessageSquareQuote, PlayCircle, Sparkles, Star, Target, X } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import * as React from 'react';
import { Avatar, Badge, Card } from '@/components/ui/surface';
import { ATTENDANCE } from '@/lib/classwork';
import { relativeDay, time } from '@/lib/format';
import type { FeedLesson } from '@/lib/parent';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/** One lesson in the parent feed: topic, what was learned, mentor's words, photos, attendance. */
export function LessonCard({ l, childName, highlight }: { l: FeedLesson; childName: string; highlight?: boolean }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [goalsOpen, setGoalsOpen] = React.useState(false);
  React.useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [highlight]);
  const att = l.attendance ? ATTENDANCE[l.attendance] : null;
  const missed = l.attendance === 'absent' || l.attendance === 'excused';
  const first = childName.split(' ')[0];

  return (
    <Card ref={ref} className={cn('scroll-mt-24 overflow-hidden', highlight && 'ring-2 ring-primary ring-offset-2 ring-offset-bg')}>
      <div className="flex items-start gap-3 p-4 pb-0 sm:p-5 sm:pb-0">
        <span className="mt-1 h-10 w-1.5 shrink-0 rounded-full" style={{ background: l.courseColor }} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-fg-subtle">
            {relativeDay(l.startsAt)}, {time(l.startsAt)} · {l.groupName}
          </div>
          <h3 className="mt-0.5 text-lg font-extrabold leading-snug tracking-tight">
            {l.status === 'cancelled' ? tr('Занятие отменено') : (l.topic ?? tr('Занятие'))}
          </h3>
          {l.programNumber && l.status !== 'cancelled' && (
            <div className="text-xs font-semibold text-primary">
              {tr('Урок')} {l.programNumber} {tr('программы')}
            </div>
          )}
        </div>
        {att && (
          <Badge tone={att.tone} className="mt-1 shrink-0">
            {att.label}
          </Badge>
        )}
      </div>

      <div className="grid gap-4 p-4 sm:p-5">
        {l.status === 'cancelled' ? (
          <p className="text-sm text-fg-muted">
            {l.cancelReason ? tr('Причина: {0}.', l.cancelReason) : tr('Центр отменил занятие.')} {tr('Урок программы перейдёт на следующее занятие.')}
          </p>
        ) : (
          <>
            {l.parentSummary && (
              <p className="text-[15px] leading-relaxed text-fg">
                <BookOpen className="mr-1.5 inline size-4 -translate-y-px text-primary" />
                {l.parentSummary}
              </p>
            )}

            {l.feedback ? (
              <>
                {l.feedback.text && (
                  <figure className="rounded-2xl bg-surface-2 p-4">
                    <blockquote className="whitespace-pre-line text-[15px] leading-relaxed">{l.feedback.text}</blockquote>
                    {l.mentorName && (
                      <figcaption className="mt-3 flex items-center gap-2 text-[13px] text-fg-subtle">
                        <Avatar name={l.mentorName} size={24} className="ring-0" /> {l.mentorName}
                        {tr(', ментор')}
                      </figcaption>
                    )}
                  </figure>
                )}
                {l.feedback.note && (
                  <div className="rounded-2xl border border-primary/25 bg-primary-soft/60 p-4">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-primary-soft-fg">
                        <MessageSquareQuote className="size-4" /> {tr('Лично про')} {first}
                      </span>
                      {l.feedback.note.rating && <Stars value={l.feedback.note.rating} />}
                    </div>
                    <p className="whitespace-pre-line text-[15px] leading-relaxed">{l.feedback.note.text}</p>
                  </div>
                )}
                {l.feedback.skills.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-fg-subtle">
                      <Sparkles className="size-3.5" /> {tr('Навыки урока')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {l.feedback.skills.map((s) => (
                        <Badge key={s.id} tone="brand">
                          {s.name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {l.feedback.media.length > 0 && <Media items={l.feedback.media} />}
              </>
            ) : (
              l.status === 'done' && (
                <p className="inline-flex items-center gap-2 text-sm text-fg-subtle">
                  <Clock3 className="size-4" /> {tr('Ментор скоро напишет, как прошло занятие.')}
                </p>
              )
            )}

            {missed && (
              <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning">
                {first} {tr('пропустил(а) это занятие')}
                {l.attendanceComment ? ` (${l.attendanceComment})` : ''}
                {tr('. Ментор подскажет, как наверстать.')}
              </p>
            )}

            {(l.goals || l.homework) && (
              <div className="border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setGoalsOpen((v) => !v)}
                  aria-expanded={goalsOpen}
                  className="flex min-h-9 w-full items-center justify-between text-left text-sm font-semibold text-fg-muted hover:text-fg"
                >
                  {tr('Цели урока')}
                  {l.homework ? tr(' и задание домой') : ''}
                  <ChevronDown className={cn('size-4 transition-transform', goalsOpen && 'rotate-180')} />
                </button>
                {goalsOpen && (
                  <div className="mt-2 grid gap-3 text-sm leading-relaxed animate-fade-in">
                    {l.goals && (
                      <p className="flex gap-2 whitespace-pre-line">
                        <Target className="mt-0.5 size-4 shrink-0 text-primary" /> {l.goals}
                      </p>
                    )}
                    {l.homework && (
                      <p className="flex gap-2 whitespace-pre-line">
                        <Home className="mt-0.5 size-4 shrink-0 text-primary" /> {l.homework}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={tr('Оценка {0} из 5', value)}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} className={cn('size-3.5', i < value ? 'fill-warning text-warning' : 'text-line-strong')} />
      ))}
    </span>
  );
}

function Media({ items }: { items: NonNullable<FeedLesson['feedback']>['media'] }) {
  const [open, setOpen] = React.useState<number | null>(null);
  const current = open === null ? null : items[open];
  return (
    <>
      <div className={cn('grid gap-1.5', items.length === 1 ? 'grid-cols-1' : items.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
        {items.map((m, i) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setOpen(i)}
            className={cn('relative overflow-hidden rounded-xl bg-surface-2', items.length === 1 ? 'aspect-video' : 'aspect-square')}
            aria-label={tr('Открыть {0} {1}', m.kind === 'video' ? tr('видео') : tr('фото'), i + 1)}
          >
            {m.kind === 'image' ? (
              <img src={m.url} alt="" loading="lazy" className="size-full object-cover transition-transform hover:scale-[1.03]" />
            ) : (
              <span className="grid size-full place-items-center text-fg-muted">
                <PlayCircle className="size-10" />
              </span>
            )}
          </button>
        ))}
      </div>
      <D.Root open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-50 bg-black/85 data-[state=open]:animate-fade-in" />
          <D.Content className="fixed inset-0 z-50 grid place-items-center p-4 outline-none" onClick={() => setOpen(null)}>
            <D.Title className="sr-only">{tr('Фото с урока')}</D.Title>
            <D.Description className="sr-only">{tr('Нажмите, чтобы закрыть')}</D.Description>
            {current &&
              (current.kind === 'image' ? (
                <img src={current.url} alt="" className="max-h-[88dvh] max-w-full rounded-xl object-contain" onClick={(e) => e.stopPropagation()} />
              ) : (
                <video src={current.url} controls autoPlay playsInline className="max-h-[88dvh] max-w-full rounded-xl" onClick={(e) => e.stopPropagation()} />
              ))}
            <D.Close
              className="absolute right-4 top-4 grid size-11 place-items-center rounded-full bg-white/15 text-white backdrop-blur"
              aria-label={tr('Закрыть')}
            >
              <X className="size-5" />
            </D.Close>
            {items.length > 1 && (
              <div className="absolute inset-x-0 bottom-6 flex justify-center gap-1.5">
                {items.map((m, i) => (
                  <button
                    key={m.key}
                    type="button"
                    aria-label={tr('Фото {0}', i + 1)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(i);
                    }}
                    className={cn('size-2.5 rounded-full', i === open ? 'bg-white' : 'bg-white/40')}
                  />
                ))}
              </div>
            )}
          </D.Content>
        </D.Portal>
      </D.Root>
    </>
  );
}
