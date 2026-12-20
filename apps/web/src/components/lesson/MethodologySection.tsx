import { BookOpen, CircleSlash, Clock, EyeOff, FileQuestion, Gamepad2, Home, Lock, MonitorPlay, Sparkles, Target, Wrench } from 'lucide-react';
import * as React from 'react';
import { ProtectedViewer } from '@/components/methodology/ProtectedViewer';
import { QuizPlayer } from '@/components/methodology/QuizPlayer';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/surface';
import type { MethodologyState, QuizQuestion } from '@/lib/domain';
import { relativeDay, time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/** Plain text with http(s) links made clickable (build videos and LEGO instructions in «Оборудование»). */
function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">
            {p.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}
          </a>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </>
  );
}

/** Goals, skills, timed plan, equipment and the protected slides of today's program lesson. */
export function MethodologySection({ state, lessonId }: { state: MethodologyState; lessonId: string }) {
  if (state.state !== 'open') return <ClosedState state={state} />;
  const l = state.lesson;
  return (
    <div className="grid gap-4">
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
          <BookOpen className="size-4" /> {l.program.name} {tr('· урок')} {l.number}
          {l.isHidden && (
            <Badge tone="warning" size="sm">
              <EyeOff /> {tr('скрыт от менторов')}
            </Badge>
          )}
        </div>
        <h2 className="mt-1.5 text-xl font-extrabold tracking-tight">{l.topic}</h2>

        {l.goals && (
          <Block icon={<Target />} title={tr('Цели урока')}>
            <p className="whitespace-pre-line">{l.goals}</p>
          </Block>
        )}
        {l.skills.length > 0 && (
          <Block icon={<Sparkles />} title={tr('Навыки')}>
            <div className="flex flex-wrap gap-1.5">
              {l.skills.map((s) => (
                <Badge key={s.id} tone="brand">
                  {s.name}
                </Badge>
              ))}
            </div>
          </Block>
        )}
        {l.plan.length > 0 && <Plan plan={l.plan} />}
        {l.equipment && (
          <Block icon={<Wrench />} title={tr('Оборудование')}>
            <p className="whitespace-pre-line break-words">
              <Linkify text={l.equipment} />
            </p>
          </Block>
        )}
        {l.homework && (
          <Block icon={<Home />} title={tr('Домашнее задание')}>
            <p className="whitespace-pre-line">{l.homework}</p>
          </Block>
        )}
      </Card>
      {!!l.quiz?.length && <QuizCard quiz={l.quiz} title={`${l.number}. ${l.topic}`} />}
      <Materials materials={l.materials} lessonId={lessonId} />
    </div>
  );
}

/** Class quiz: the mentor opens it full screen on the projector (usually 5–7 minutes before the pit stop). */
export function QuizCard({ quiz, title }: { quiz: QuizQuestion[]; title: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Card className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-fg [&_svg]:size-6">
        <Gamepad2 />
      </span>
      <div className="min-w-0 flex-[1_1_220px]">
        <h3 className="font-bold">{tr('Квиз урока')}</h3>
        <p className="text-sm text-fg-muted">{tr('{0} вопросов на казахском и русском. Две команды отвечают по очереди.', quiz.length)}</p>
      </div>
      <Button onClick={() => setOpen(true)}>
        <MonitorPlay /> {tr('Запустить на проекторе')}
      </Button>
      {open && <QuizPlayer quiz={quiz} title={title} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function Block({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide text-fg-subtle [&_svg]:size-4">
        {icon} {title}
      </h3>
      <div className="text-[15px] leading-relaxed text-fg">{children}</div>
    </section>
  );
}

function Plan({ plan }: { plan: { title: string; minutes: number; description?: string }[] }) {
  let t = 0;
  const total = plan.reduce((s, p) => s + p.minutes, 0);
  return (
    <Block icon={<Clock />} title={tr('План · {0} мин', total)}>
      <ol className="relative grid gap-0">
        {plan.map((p, i) => {
          const from = t;
          t += p.minutes;
          return (
            <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
              {i < plan.length - 1 && <span className="absolute left-[15px] top-8 bottom-0 w-px bg-line" aria-hidden />}
              <span className="tabular z-10 grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary-soft-fg">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1 pt-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold">{p.title}</span>
                  <span className="tabular text-xs font-semibold text-fg-subtle">
                    {from}–{t} {tr('мин')}
                  </span>
                </div>
                {p.description && <p className="mt-0.5 whitespace-pre-line text-sm leading-relaxed text-fg-muted">{p.description}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </Block>
  );
}

function Materials({
  materials,
  lessonId,
}: {
  materials: { id: string; title: string; kind: 'document' | 'image' | 'video'; status: string }[];
  lessonId: string;
}) {
  const ready = materials.filter((m) => m.status === 'ready');
  const [active, setActive] = React.useState(ready[0]?.id);
  const current = ready.find((m) => m.id === active) ?? ready[0];
  if (!materials.length) return null;
  if (!current) return <Card className="p-5 text-sm text-fg-muted">{tr('Материалы урока ещё обрабатываются. Обновите страницу через минуту.')}</Card>;
  return (
    <div className="grid gap-2">
      {ready.length > 1 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={tr('Материалы урока')}>
          {ready.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={m.id === current.id}
              onClick={() => setActive(m.id)}
              className={cn(
                'shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
                m.id === current.id ? 'border-primary bg-primary text-primary-fg' : 'border-line bg-surface text-fg-muted hover:text-fg',
              )}
            >
              {m.title}
            </button>
          ))}
        </div>
      )}
      <ProtectedViewer key={current.id} materialId={current.id} groupLessonId={lessonId} kind={current.kind} title={current.title} />
    </div>
  );
}

function ClosedState({ state }: { state: Exclude<MethodologyState, { state: 'open' }> }) {
  const [, tick] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => {
    if (state.state !== 'locked') return;
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [state.state]);

  const content = (() => {
    switch (state.state) {
      case 'locked': {
        const ms = new Date(state.releaseAt).getTime() - Date.now();
        const h = Math.max(0, Math.floor(ms / 3600_000));
        const m = Math.max(0, Math.ceil((ms % 3600_000) / 60_000));
        return {
          icon: <Lock />,
          title: tr('Методика урока {0} откроется {1} в {2}', state.programNumber ?? '', relativeDay(state.releaseAt).toLowerCase(), time(state.releaseAt)),
          text: ms > 0 ? tr('Через {0}{1} мин. Мы пришлём уведомление.', h ? tr('{0} ч ', h) : '', m) : tr('Обновите страницу.'),
        };
      }
      case 'no_program':
        return {
          icon: <CircleSlash />,
          title: tr('Группе не назначена программа'),
          text: tr('Попросите администратора выбрать программу методики в настройках группы.'),
        };
      case 'missing':
        return {
          icon: <FileQuestion />,
          title: tr('Урок {0} ещё не добавлен в программу', state.programNumber),
          text: tr('Администратор пока не загрузил этот урок.'),
        };
      case 'hidden':
        return { icon: <EyeOff />, title: tr('Урок временно скрыт'), text: tr('Администратор дорабатывает материалы этого урока.') };
      case 'cancelled':
        return { icon: <CircleSlash />, title: tr('Занятие отменено'), text: tr('Методика не нужна — урок программы перейдёт на следующее занятие.') };
      default:
        return { icon: <FileQuestion />, title: tr('Номер урока не определён'), text: tr('Обратитесь к администратору.') };
    }
  })();
  return (
    <Card className="flex items-start gap-4 p-5">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg-muted [&_svg]:size-5">{content.icon}</span>
      <div>
        <h3 className="font-bold">{content.title}</h3>
        <p className="mt-1 text-sm text-fg-muted">{content.text}</p>
      </div>
    </Card>
  );
}
