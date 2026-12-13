import { ArrowRight, Lightbulb, RotateCcw, Star, Trophy, X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import type { QuizQuestion } from '@/lib/domain';
import { cn } from '@/lib/utils';

type QuizLang = 'kk' | 'ru';

/** Words the children see on the projector. They follow the quiz language, not the interface language. */
const WORDS = {
  kk: {
    teams: ['Көк команда', 'Сары команда'],
    turn: 'Кезек',
    right: ['Дұрыс!', 'Жарайсың!', 'Керемет!', 'Тап таптың!'],
    answer: 'Дұрыс жауап',
    next: 'Келесі',
    finish: 'Нәтиже',
    won: 'жеңді!',
    draw: 'Тең түсті! Екі команда да мықты',
    again: 'Қайта ойнау',
    close: 'Жабу',
    question: 'сұрақ',
  },
  ru: {
    teams: ['Синяя команда', 'Жёлтая команда'],
    turn: 'Ход',
    right: ['Верно!', 'Молодцы!', 'Отлично!', 'В точку!'],
    answer: 'Правильный ответ',
    next: 'Дальше',
    finish: 'Итоги',
    won: 'победила!',
    draw: 'Ничья! Обе команды сильные',
    again: 'Сыграть снова',
    close: 'Закрыть',
    question: 'вопрос',
  },
} as const;

/** Answer cards: colour + shape, so a child who cannot read yet answers «the red circle». */
const ANSWER_STYLES = [
  { bg: 'bg-rose-500', shape: <circle cx="20" cy="20" r="15" /> },
  { bg: 'bg-brand-500', shape: <rect x="5" y="5" width="30" height="30" rx="5" /> },
  { bg: 'bg-emerald-500', shape: <path d="M20 4 37 34H3Z" /> },
  { bg: 'bg-amber-500', shape: <path d="M20 3 37 20 20 37 3 20Z" /> },
];
const TEAM_STYLES = ['bg-brand-500', 'bg-amber-400 text-brand-950'];

interface Round {
  q: QuizQuestion;
  order: number[];
  result?: boolean;
}

const shuffle = <T,>(a: T[]) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const makeRounds = (quiz: QuizQuestion[]): Round[] => quiz.map((q) => ({ q, order: shuffle(q.options.map((_, i) => i)) }));

function beep(ok: boolean) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.type = 'triangle';
    const notes = ok ? [523, 659, 784] : [311, 233];
    notes.forEach((f, i) => o.frequency.setValueAtTime(f, ctx.currentTime + i * 0.12));
    g.gain.setValueAtTime(0.16, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + notes.length * 0.12 + 0.2);
    o.start();
    o.stop(ctx.currentTime + notes.length * 0.12 + 0.25);
    o.onended = () => ctx.close();
  } catch {
    /* sound is optional */
  }
}

/**
 * Full-screen class quiz for the projector: two teams answer in turns, the mentor clicks the answer the team chose.
 * Keys: 1–4 pick an answer, Enter/Space goes on, Esc closes.
 */
export function QuizPlayer({ quiz, title, onClose }: { quiz: QuizQuestion[]; title: string; onClose: () => void }) {
  const [lang, setLang] = React.useState<QuizLang>('kk');
  const [rounds, setRounds] = React.useState(() => makeRounds(quiz));
  const [index, setIndex] = React.useState(0);
  const [picked, setPicked] = React.useState<number | null>(null);
  const [score, setScore] = React.useState<[number, number]>([0, 0]);
  const [burst, setBurst] = React.useState(0);
  const w = WORDS[lang];
  const done = index >= rounds.length;
  const round = rounds[index];
  const turn = index % 2;

  const answer = React.useCallback(
    (option: number) => {
      if (picked !== null || !round) return;
      const ok = option === round.q.correct;
      setPicked(option);
      setRounds((rs) => rs.map((r, i) => (i === index ? { ...r, result: ok } : r)));
      if (ok) {
        setScore((s) => (turn === 0 ? [s[0] + 1, s[1]] : [s[0], s[1] + 1]));
        setBurst((b) => b + 1);
      }
      beep(ok);
    },
    [picked, round, index, turn],
  );
  const next = React.useCallback(() => {
    setPicked(null);
    setIndex((i) => i + 1);
  }, []);
  const restart = () => {
    setRounds(makeRounds(quiz));
    setIndex(0);
    setPicked(null);
    setScore([0, 0]);
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (done || !round) return;
      const n = Number(e.key);
      if (picked === null && n >= 1 && n <= round.order.length) answer(round.order[n - 1]);
      else if (picked !== null && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer, next, onClose, picked, round, done]);

  React.useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const winner = score[0] === score[1] ? -1 : score[0] > score[1] ? 0 : 1;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[70] flex flex-col overflow-y-auto bg-bg text-fg animate-fade-in">
      <Confetti key={burst} active={burst > 0 || (done && winner >= 0)} />
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3 sm:px-8">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-fg">
          <Star className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-primary">S7 Robotics · WeDo 2.0</p>
          <h2 className="truncate text-lg font-extrabold sm:text-xl">{title}</h2>
        </div>
        <div className="flex rounded-full border border-line bg-surface-2 p-1" role="group" aria-label="Тіл / Язык">
          {(['kk', 'ru'] as const).map((l) => (
            <button
              key={l}
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
              className={cn('min-h-9 rounded-full px-4 text-sm font-bold transition-colors', lang === l ? 'bg-primary text-primary-fg' : 'text-fg-muted hover:text-fg')}
            >
              {l === 'kk' ? 'ҚАЗ' : 'РУС'}
            </button>
          ))}
        </div>
        <button onClick={onClose} aria-label={w.close} className="grid size-10 place-items-center rounded-xl text-fg-muted hover:bg-surface-2 hover:text-fg">
          <X className="size-5" />
        </button>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-5 sm:px-8 sm:py-8">
        <div className="grid grid-cols-2 gap-3">
          {[0, 1].map((t) => (
            <div
              key={t}
              className={cn(
                'flex items-center justify-between rounded-2xl px-4 py-3 font-extrabold text-white shadow-card transition-all sm:px-6',
                TEAM_STYLES[t],
                !done && turn === t ? 'scale-[1.02] ring-4 ring-fg/80' : 'opacity-60',
                done && 'opacity-100',
              )}
            >
              <span className="text-sm sm:text-lg">{w.teams[t]}</span>
              <span className="tabular text-3xl sm:text-5xl">{score[t]}</span>
            </div>
          ))}
        </div>

        {!done && round ? (
          <section className="flex flex-1 flex-col rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-9">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex gap-1.5" aria-label={`${index + 1} / ${rounds.length}`}>
                {rounds.map((r, i) => (
                  <span
                    key={i}
                    className={cn(
                      'size-3 rounded-full',
                      r.result === true ? 'bg-success' : r.result === false ? 'bg-danger' : i === index ? 'bg-fg' : 'bg-line-strong',
                    )}
                  />
                ))}
              </div>
              <span className="text-sm font-semibold text-fg-subtle">
                {w.turn}: {w.teams[turn]}
              </span>
            </div>
            <p className="mt-4 text-2xl font-extrabold leading-tight tracking-tight sm:mt-6 sm:text-4xl lg:text-5xl">{round.q.question[lang]}</p>

            <div className={cn('mt-6 grid gap-3 sm:mt-10 sm:gap-4', round.order.length === 4 ? 'sm:grid-cols-2' : 'md:grid-cols-3')}>
              {round.order.map((opt, pos) => {
                const style = ANSWER_STYLES[pos];
                const isRight = opt === round.q.correct;
                return (
                  <button
                    key={opt}
                    onClick={() => answer(opt)}
                    disabled={picked !== null}
                    className={cn(
                      'flex min-h-24 items-center gap-4 rounded-2xl px-5 py-4 text-left text-lg font-bold text-white shadow-card transition-all sm:text-2xl',
                      'hover:-translate-y-0.5 hover:shadow-pop focus-visible:ring-4 focus-visible:ring-ring disabled:cursor-default',
                      style.bg,
                      picked !== null && !isRight && 'opacity-35',
                      picked !== null && isRight && 'ring-4 ring-fg',
                      picked === opt && !isRight && 'animate-[shake_.4s]',
                    )}
                  >
                    <svg viewBox="0 0 40 40" className="size-10 shrink-0 fill-white/95" aria-hidden>
                      {style.shape}
                    </svg>
                    <span>{round.q.options[opt][lang]}</span>
                  </button>
                );
              })}
            </div>

            {picked !== null && (
              <div className="mt-6 flex flex-wrap items-center gap-4 rounded-2xl bg-surface-2 p-4 animate-rise sm:p-5">
                <div className="min-w-0 flex-[1_1_320px]">
                  <h3 className={cn('text-xl font-extrabold sm:text-2xl', picked === round.q.correct ? 'text-success' : 'text-danger')}>
                    {picked === round.q.correct ? w.right[index % w.right.length] : `${w.answer}: ${round.q.options[round.q.correct][lang]}`}
                  </h3>
                  {round.q.fact?.[lang] && (
                    <p className="mt-1 flex items-start gap-2 text-base text-fg-muted sm:text-lg">
                      <Lightbulb className="mt-1 size-5 shrink-0 text-warning" /> {round.q.fact[lang]}
                    </p>
                  )}
                </div>
                <button
                  autoFocus
                  onClick={next}
                  className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-6 text-lg font-bold text-primary-fg shadow-brand hover:bg-primary-hover"
                >
                  {index + 1 < rounds.length ? w.next : w.finish} <ArrowRight className="size-5" />
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-line bg-surface p-8 text-center shadow-card">
            <Trophy className="size-20 text-amber-500 animate-scale-in" />
            <h3 className="mt-4 text-3xl font-extrabold sm:text-5xl">{winner < 0 ? w.draw : `${w.teams[winner as 0 | 1]} ${w.won}`}</h3>
            <p className="tabular mt-3 text-4xl font-extrabold text-fg-muted">
              {score[0]} : {score[1]}
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <button onClick={restart} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-6 text-lg font-bold text-primary-fg shadow-brand hover:bg-primary-hover">
                <RotateCcw className="size-5" /> {w.again}
              </button>
              <button onClick={onClose} className="inline-flex min-h-12 items-center rounded-xl border border-line px-6 text-lg font-bold hover:bg-surface-2">
                {w.close}
              </button>
            </div>
          </section>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Confetti({ active }: { active: boolean }) {
  const pieces = React.useMemo(
    () =>
      Array.from({ length: 60 }, () => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        color: ['#1e9be6', '#f43f5e', '#10b981', '#f59e0b', '#82cbf4'][Math.floor(Math.random() * 5)],
      })),
    [],
  );
  if (!active) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[71] overflow-hidden motion-reduce:hidden" aria-hidden>
      {pieces.map((p, i) => (
        <i
          key={i}
          className="absolute -top-5 block h-4 w-3 rounded-sm animate-[confetti_2.4s_linear_forwards]"
          style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s` }}
        />
      ))}
    </div>
  );
}
