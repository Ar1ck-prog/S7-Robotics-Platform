import { ArrowRight, Check, Lightbulb, Pause, Play, RotateCcw, Timer, Trophy, X, Zap } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import type { QuizQuestion } from '@/lib/domain';
import { cn } from '@/lib/utils';

type QuizLang = 'kk' | 'ru';
type Phase = 'intro' | 'countdown' | 'question' | 'steal' | 'reveal' | 'final';

/** Words the children see on the projector. They follow the quiz language, not the interface language. */
const WORDS = {
  kk: {
    teams: ['Көк команда', 'Сары команда'],
    turn: 'Кезек',
    right: ['Дұрыс!', 'Жарайсың!', 'Керемет!', 'Тап таптың!'],
    wrong: 'Қате!',
    steal: 'жауап бере алады!',
    stealHint: 'Бір мүмкіндік бар. Дұрыс тапса, ұпай соларға.',
    timeUp: 'Уақыт бітті!',
    answer: 'Дұрыс жауап',
    next: 'Келесі',
    finish: 'Нәтиже',
    won: 'жеңді!',
    draw: 'Тең түсті! Екі команда да мықты',
    again: 'Қайта ойнау',
    start: 'Бастаймыз!',
    rules: ['Командалар кезекпен жауап береді', 'Қате болса, екінші команда жауап бере алады', 'Әр дұрыс жауапқа бір жұлдыз'],
    streak: 'қатарынан',
    question: 'сұрақ',
    timer: 'Таймер',
    ready: 'Дайынсыңдар ма?',
  },
  ru: {
    teams: ['Синяя команда', 'Жёлтая команда'],
    turn: 'Ход',
    right: ['Верно!', 'Молодцы!', 'Отлично!', 'В точку!'],
    wrong: 'Неверно!',
    steal: 'может ответить!',
    stealHint: 'Одна попытка. Угадают — очко им.',
    timeUp: 'Время вышло!',
    answer: 'Правильный ответ',
    next: 'Дальше',
    finish: 'Итоги',
    won: 'победила!',
    draw: 'Ничья! Обе команды сильные',
    again: 'Сыграть снова',
    start: 'Начинаем!',
    rules: ['Команды отвечают по очереди', 'Ошиблись — может ответить вторая команда', 'За каждый верный ответ звезда'],
    streak: 'подряд',
    question: 'вопрос',
    timer: 'Таймер',
    ready: 'Готовы?',
  },
} as const;

/** Answer cards: colour + shape + key, so a child who cannot read yet answers «the red circle». */
const ANSWERS = [
  { card: 'from-rose-500 to-rose-600 shadow-rose-900/40', shape: <circle cx="20" cy="20" r="15" /> },
  { card: 'from-sky-500 to-blue-600 shadow-blue-900/40', shape: <rect x="5" y="5" width="30" height="30" rx="5" /> },
  { card: 'from-emerald-500 to-emerald-600 shadow-emerald-900/40', shape: <path d="M20 4 37 34H3Z" /> },
  { card: 'from-amber-400 to-orange-500 shadow-orange-900/40', shape: <path d="M20 3 37 20 20 37 3 20Z" /> },
];
const TEAMS = [
  { ring: 'ring-sky-300', bg: 'from-sky-500 to-blue-700', text: 'text-sky-200', face: '#3D9BFF' },
  { ring: 'ring-amber-200', bg: 'from-amber-300 to-orange-500', text: 'text-amber-200', face: '#FFC22E' },
];
const SECONDS = 25;

interface Round {
  q: QuizQuestion;
  order: number[];
  picked: number[];
  winner: 0 | 1 | null;
}

const shuffle = <T,>(a: T[]) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const makeRounds = (quiz: QuizQuestion[]): Round[] => quiz.map((q) => ({ q, order: shuffle(q.options.map((_, i) => i)), picked: [], winner: null }));

let audio: AudioContext | null = null;
function tone(notes: number[], step = 0.12, type: OscillatorType = 'triangle', vol = 0.16) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audio ??= new Ctx();
    const ctx = audio;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.type = type;
    notes.forEach((f, i) => o.frequency.setValueAtTime(f, ctx.currentTime + i * step));
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + notes.length * step + 0.2);
    o.start();
    o.stop(ctx.currentTime + notes.length * step + 0.25);
  } catch {
    /* no sound — fine */
  }
}
const sfx = {
  right: () => tone([523, 659, 784, 1046]),
  wrong: () => tone([311, 233], 0.16, 'sawtooth', 0.08),
  tick: () => tone([880], 0.05, 'square', 0.04),
  go: () => tone([392, 523, 659], 0.1),
  fanfare: () => tone([523, 523, 523, 659, 784, 659, 784, 1046], 0.13),
};

function Robot({ color, happy, className }: { color: string; happy?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <line x1="32" y1="4" x2="32" y2="12" stroke="#0E1E45" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="5" r="4" fill="#FF5B4A" stroke="#0E1E45" strokeWidth="2.5" />
      <rect x="8" y="12" width="48" height="40" rx="14" fill={color} stroke="#0E1E45" strokeWidth="3.5" />
      <rect x="15" y="21" width="34" height="17" rx="8" fill="#0E1E45" />
      <circle cx="25" cy="29.5" r="4" fill="#5CF2B5" />
      <circle cx="39" cy="29.5" r="4" fill="#5CF2B5" />
      {happy ? (
        <path d="M24 44 Q32 50 40 44" fill="none" stroke="#0E1E45" strokeWidth="3" strokeLinecap="round" />
      ) : (
        <line x1="25" y1="45" x2="39" y2="45" stroke="#0E1E45" strokeWidth="3" strokeLinecap="round" />
      )}
    </svg>
  );
}

/** Full-screen class quiz for the projector: two teams take turns, a missed question can be stolen, a timer keeps the pace. */
export function QuizPlayer({ quiz, title, onClose }: { quiz: QuizQuestion[]; title: string; onClose: () => void }) {
  const [lang, setLang] = React.useState<QuizLang>(() => {
    try {
      return localStorage.getItem('s7-quiz-lang') === 'ru' ? 'ru' : 'kk';
    } catch {
      return 'kk';
    }
  });
  const w = WORDS[lang];
  const [rounds, setRounds] = React.useState(() => makeRounds(quiz));
  const [i, setI] = React.useState(0);
  const [phase, setPhase] = React.useState<Phase>('intro');
  const [scores, setScores] = React.useState<[number, number]>([0, 0]);
  const [streak, setStreak] = React.useState<[number, number]>([0, 0]);
  const [count, setCount] = React.useState(3);
  const [left, setLeft] = React.useState(SECONDS);
  const [timerOn, setTimerOn] = React.useState(true);
  const [praise, setPraise] = React.useState(0);
  const [bump, setBump] = React.useState<0 | 1 | null>(null);
  const [shake, setShake] = React.useState<number | null>(null);

  const r = rounds[i];
  const turn = (i % 2) as 0 | 1; // team that answers first this round
  const answering = (phase === 'steal' ? 1 - turn : turn) as 0 | 1;
  const t = (x: { kk: string; ru?: string }) => (lang === 'ru' && x.ru ? x.ru : x.kk);

  const setLanguage = (l: QuizLang) => {
    setLang(l);
    try {
      localStorage.setItem('s7-quiz-lang', l);
    } catch {
      /* private mode */
    }
  };

  // 3-2-1 before the first question
  React.useEffect(() => {
    if (phase !== 'countdown') return;
    if (count === 0) {
      sfx.go();
      setPhase('question');
      setLeft(SECONDS);
      return;
    }
    sfx.tick();
    const id = window.setTimeout(() => setCount((c) => c - 1), 800);
    return () => window.clearTimeout(id);
  }, [phase, count]);

  // answer timer (questions and steals)
  React.useEffect(() => {
    if (!timerOn || (phase !== 'question' && phase !== 'steal')) return;
    if (left <= 0) {
      sfx.wrong();
      setRounds((rs) => rs.map((x, k) => (k === i ? { ...x, winner: null } : x)));
      setStreak([0, 0]);
      setPhase('reveal');
      return;
    }
    if (left <= 5) sfx.tick();
    const id = window.setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [phase, left, timerOn, i]);

  const answer = React.useCallback(
    (opt: number) => {
      if (phase !== 'question' && phase !== 'steal') return;
      if (r.picked.includes(opt)) return;
      const ok = opt === r.q.correct;
      const team = answering;
      setRounds((rs) => rs.map((x, k) => (k === i ? { ...x, picked: [...x.picked, opt], winner: ok ? team : null } : x)));
      if (ok) {
        sfx.right();
        setScores((s) => (team === 0 ? [s[0] + 1, s[1]] : [s[0], s[1] + 1]));
        setStreak((s) => (team === 0 ? [s[0] + 1, 0] : [0, s[1] + 1]));
        setBump(team);
        setPraise(Math.floor(Math.random() * w.right.length));
        setPhase('reveal');
      } else {
        sfx.wrong();
        setShake(opt);
        window.setTimeout(() => setShake(null), 450);
        setStreak((s) => (team === 0 ? [0, s[1]] : [s[0], 0]));
        const optionsLeft = r.q.options.length - r.picked.length - 1;
        if (phase === 'question' && optionsLeft > 1) {
          setPhase('steal');
          setLeft(Math.ceil(SECONDS / 2));
        } else setPhase('reveal');
      }
    },
    [phase, r, answering, i, w.right.length],
  );

  const next = React.useCallback(() => {
    if (phase !== 'reveal') return;
    setBump(null);
    if (i + 1 >= rounds.length) {
      sfx.fanfare();
      setPhase('final');
      return;
    }
    setI(i + 1);
    setLeft(SECONDS);
    setPhase('question');
  }, [phase, i, rounds.length]);

  const restart = () => {
    setRounds(makeRounds(quiz));
    setI(0);
    setScores([0, 0]);
    setStreak([0, 0]);
    setCount(3);
    setPhase('countdown');
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (phase === 'intro' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        return setPhase('countdown');
      }
      if (/^[1-4]$/.test(e.key) && r) {
        const opt = r.order[Number(e.key) - 1];
        if (opt !== undefined) answer(opt);
      }
      if ((e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') && phase === 'reveal') {
        e.preventDefault();
        next();
      }
      if (e.key.toLowerCase() === 't') setTimerOn((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, r, answer, next, onClose]);

  React.useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const correctText = r ? t(r.q.options[r.q.correct]) : '';
  const winner = scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1;
  const revealOk = phase === 'reveal' && r?.winner != null;
  const timeUp = phase === 'reveal' && r?.winner == null && r.picked.length === 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="qz-stage fixed inset-0 z-[70] flex flex-col overflow-y-auto text-white animate-fade-in"
    >
      {/* top bar */}
      <header className="flex items-center gap-3 px-4 py-3 sm:px-8 sm:py-4">
        <span className="grid size-10 place-items-center rounded-xl bg-white/10 text-sm font-black ring-1 ring-white/20">S7</span>
        <div className="min-w-0 flex-1">
          <p className="hidden text-[11px] font-bold uppercase tracking-[0.2em] text-sky-200/80 sm:block">S7 Robotics · WeDo 2.0</p>
          <p className="truncate text-sm font-bold sm:text-base">{title}</p>
        </div>
        {(phase === 'question' || phase === 'steal' || phase === 'reveal') && (
          <div className="hidden items-center gap-1.5 sm:flex" aria-label={`${i + 1} / ${rounds.length}`}>
            {rounds.map((x, k) => (
              <span
                key={k}
                className={cn(
                  'h-2.5 rounded-full transition-all',
                  k === i ? 'w-8 bg-white' : 'w-2.5',
                  k < i && (x.winner === 0 ? 'bg-sky-400' : x.winner === 1 ? 'bg-amber-300' : 'bg-white/30'),
                  k > i && 'bg-white/15',
                )}
              />
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setTimerOn((v) => !v)}
          title={`${w.timer} (T)`}
          className={cn('grid size-10 place-items-center rounded-xl ring-1 ring-white/20 transition-colors', timerOn ? 'bg-white/15' : 'bg-white/5 text-white/50')}
        >
          {timerOn ? <Timer className="size-5" /> : <Pause className="size-5" />}
        </button>
        <div className="flex overflow-hidden rounded-xl ring-1 ring-white/20">
          {(['kk', 'ru'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLanguage(l)}
              className={cn('px-3 py-2 text-xs font-black', lang === l ? 'bg-white text-[#0E1E45]' : 'bg-white/5 text-white/70 hover:bg-white/10')}
            >
              {l === 'kk' ? 'ҚАЗ' : 'РУС'}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Esc" className="grid size-10 place-items-center rounded-xl bg-white/10 ring-1 ring-white/20 hover:bg-white/20">
          <X className="size-5" />
        </button>
      </header>

      {/* scoreboard */}
      {phase !== 'intro' && phase !== 'final' && (
        <div className="grid grid-cols-2 gap-3 px-4 sm:gap-6 sm:px-8">
          {[0, 1].map((k) => {
            const active = (phase === 'question' || phase === 'steal' || phase === 'countdown') && answering === k;
            return (
              <div
                key={k}
                className={cn(
                  'relative flex items-center gap-2 rounded-3xl bg-gradient-to-br p-3 pl-4 pr-4 transition-all duration-300 sm:gap-4 sm:p-4 sm:pr-5',
                  TEAMS[k].bg,
                  active ? cn('scale-[1.02] opacity-100 ring-4 qz-glow', TEAMS[k].ring) : 'opacity-75 saturate-[.9]',
                )}
              >
                <Robot color={TEAMS[k].face} happy={bump === k} className={cn('hidden size-12 shrink-0 sm:block sm:size-16', bump === k && 'qz-pop')} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black text-[#0E1E45] sm:text-lg">{w.teams[k]}</p>
                  {active ? (
                    <p className="whitespace-nowrap text-xs font-bold uppercase tracking-wider text-[#0E1E45]/75">{w.turn} ▸</p>
                  ) : streak[k] >= 2 ? (
                    <p className="flex items-center gap-1 text-xs font-bold text-[#0E1E45]/75">
                      <Zap className="size-3.5" /> {streak[k]} {w.streak}
                    </p>
                  ) : null}
                </div>
                <span key={scores[k]} className={cn('tabular text-4xl font-black text-[#0E1E45] sm:text-6xl', bump === k && 'qz-pop')}>
                  {scores[k]}
                </span>
                {bump === k && <span className="qz-float absolute -top-3 right-6 text-2xl font-black text-white drop-shadow">+1</span>}
              </div>
            );
          })}
        </div>
      )}

      <main className="flex flex-1 flex-col px-4 pb-6 pt-4 sm:px-8 sm:pb-8">
        {phase === 'intro' && (
          <div className="m-auto grid w-full max-w-3xl place-items-center gap-6 text-center qz-rise">
            <div className="flex items-end gap-6">
              <Robot color={TEAMS[0].face} happy className="size-24 qz-bob sm:size-32" />
              <Robot color={TEAMS[1].face} happy className="size-24 qz-bob [animation-delay:.4s] sm:size-32" />
            </div>
            <h2 className="text-4xl font-black tracking-tight sm:text-6xl">{w.ready}</h2>
            <p className="text-lg font-bold text-sky-100/80">
              {rounds.length} {w.question} · {w.teams[0]} / {w.teams[1]}
            </p>
            <ul className="grid gap-2 text-left text-base font-semibold sm:text-xl">
              {w.rules.map((x, k) => (
                <li key={k} className="flex items-center gap-3">
                  <span className="grid size-8 place-items-center rounded-full bg-white/15 text-sm font-black">{k + 1}</span>
                  {x}
                </li>
              ))}
            </ul>
            <button
              type="button"
              autoFocus
              onClick={() => setPhase('countdown')}
              className="mt-2 inline-flex items-center gap-3 rounded-2xl bg-white px-8 py-4 text-xl font-black text-[#0E1E45] shadow-[0_8px_0_#7dd3fc] transition-transform active:translate-y-1 active:shadow-[0_4px_0_#7dd3fc] sm:text-2xl"
            >
              <Play className="size-6 fill-current" /> {w.start}
            </button>
          </div>
        )}

        {phase === 'countdown' && (
          <div className="m-auto">
            <span key={count} className="qz-count block text-[10rem] font-black leading-none sm:text-[16rem]">
              {count || '!'}
            </span>
          </div>
        )}

        {r && (phase === 'question' || phase === 'steal' || phase === 'reveal') && (
          <div key={i} className="mx-auto flex w-full max-w-6xl flex-1 flex-col">
            <div className="flex items-start gap-4">
              <p className="mt-1 shrink-0 rounded-xl bg-white/10 px-3 py-1.5 text-sm font-black tabular sm:text-base">
                {i + 1}/{rounds.length}
              </p>
              <h2 className="qz-rise flex-1 text-2xl font-black leading-tight sm:text-4xl lg:text-5xl">{t(r.q.question)}</h2>
              {timerOn && (phase === 'question' || phase === 'steal') && <TimerRing left={left} total={phase === 'steal' ? Math.ceil(SECONDS / 2) : SECONDS} />}
            </div>

            {phase === 'steal' && (
              <p className="qz-rise mt-4 rounded-2xl bg-white/10 px-4 py-3 text-lg font-bold sm:text-xl">
                <span className={TEAMS[answering].text}>{w.teams[answering]}</span> {w.steal} <span className="text-white/70">{w.stealHint}</span>
              </p>
            )}

            <div className="mt-5 grid flex-1 content-start gap-3 sm:grid-cols-2 sm:gap-4">
              {r.order.map((opt, pos) => {
                const style = ANSWERS[pos % 4];
                const picked = r.picked.includes(opt);
                const isRight = opt === r.q.correct;
                const done = phase === 'reveal';
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={done || picked}
                    onClick={() => answer(opt)}
                    style={{ animationDelay: `${pos * 70}ms` }}
                    className={cn(
                      'qz-pop group relative flex min-h-20 items-center gap-4 rounded-3xl bg-gradient-to-br p-4 text-left shadow-lg ring-white/0 transition-all sm:min-h-28 sm:p-5',
                      style.card,
                      !done && !picked && 'hover:-translate-y-1 hover:ring-4 hover:ring-white/60',
                      done && isRight && 'ring-8 ring-emerald-300 qz-glow',
                      ((done && !isRight) || (picked && !isRight)) && 'opacity-30 saturate-50',
                      shake === opt && 'animate-[shake_.4s]',
                    )}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-black/20 text-lg font-black sm:size-12">{pos + 1}</span>
                    <svg viewBox="0 0 40 40" className="size-9 shrink-0 fill-white/90 sm:size-11" aria-hidden>
                      {style.shape}
                    </svg>
                    <span className="flex-1 text-xl font-extrabold leading-snug drop-shadow-sm sm:text-3xl">{t(r.q.options[opt])}</span>
                    {done && isRight && (
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-emerald-600 qz-pop">
                        <Check className="size-6" strokeWidth={4} />
                      </span>
                    )}
                    {picked && !isRight && <X className="size-8 shrink-0" strokeWidth={4} />}
                  </button>
                );
              })}
            </div>

            {phase === 'reveal' && (
              <div className="qz-rise mt-5 flex flex-wrap items-center gap-4 rounded-3xl bg-white p-4 text-[#0E1E45] sm:p-5">
                <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', revealOk ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600')}>
                  {revealOk ? <Trophy className="size-6" /> : <Lightbulb className="size-6" />}
                </span>
                <div className="min-w-0 flex-[1_1_320px]">
                  <p className="text-lg font-black sm:text-2xl">
                    {revealOk ? `${w.right[praise]} ${w.teams[r.winner!]} +1` : timeUp ? w.timeUp : w.wrong}{' '}
                    {!revealOk && (
                      <span className="font-bold text-[#0E1E45]/70">
                        {w.answer}: {correctText}
                      </span>
                    )}
                  </p>
                  {r.q.fact && <p className="mt-1 text-base font-semibold text-[#0E1E45]/75 sm:text-lg">{t(r.q.fact)}</p>}
                </div>
                <button
                  type="button"
                  autoFocus
                  onClick={next}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#0E1E45] px-6 py-3.5 text-lg font-black text-white shadow-[0_6px_0_#3D9BFF] active:translate-y-1 active:shadow-[0_3px_0_#3D9BFF]"
                >
                  {i + 1 >= rounds.length ? w.finish : w.next} <ArrowRight className="size-5" />
                </button>
              </div>
            )}
          </div>
        )}

        {phase === 'final' && (
          <div className="m-auto grid w-full max-w-3xl place-items-center gap-6 text-center">
            <Confetti />
            <Trophy className="size-24 text-amber-300 qz-pop drop-shadow-[0_0_30px_rgba(252,211,77,.6)] sm:size-32" />
            <h2 className="text-4xl font-black sm:text-6xl">{winner == null ? w.draw : `${w.teams[winner]} ${w.won}`}</h2>
            <div className="flex items-end justify-center gap-4 sm:gap-8">
              {[0, 1].map((k) => (
                <div key={k} className="grid place-items-center gap-2">
                  <Robot color={TEAMS[k].face} happy={winner == null || winner === k} className={cn('size-16 sm:size-20', winner === k && 'qz-bob')} />
                  <div
                    className={cn(
                      'grid w-28 place-items-center rounded-t-3xl bg-gradient-to-b pt-3 text-[#0E1E45] sm:w-40',
                      TEAMS[k].bg,
                      winner === k ? 'h-44 sm:h-56' : winner == null ? 'h-36 sm:h-48' : 'h-28 sm:h-36',
                    )}
                  >
                    <span className="tabular text-5xl font-black sm:text-7xl">{scores[k]}</span>
                    <span className="self-end pb-3 text-xs font-black sm:text-sm">{w.teams[k]}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" onClick={restart} className="inline-flex items-center gap-2 rounded-2xl bg-white px-6 py-3.5 text-lg font-black text-[#0E1E45]">
                <RotateCcw className="size-5" /> {w.again}
              </button>
              <button type="button" onClick={onClose} className="rounded-2xl bg-white/10 px-6 py-3.5 text-lg font-black ring-1 ring-white/30">
                <X className="mr-1 inline size-5" /> Esc
              </button>
            </div>
          </div>
        )}
      </main>
      {revealOk && <Confetti small />}
    </div>,
    document.body,
  );
}

function TimerRing({ left, total }: { left: number; total: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const frac = Math.max(0, left / total);
  const danger = left <= 5;
  return (
    <div className={cn('relative grid size-16 shrink-0 place-items-center sm:size-20', danger && 'animate-[shake_.5s_infinite]')} aria-label={`${left}`}>
      <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgb(255 255 255 / .15)" strokeWidth="7" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke={danger ? '#fb7185' : '#7dd3fc'}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: 'stroke-dashoffset 1s linear' }}
        />
      </svg>
      <span className={cn('tabular text-2xl font-black sm:text-3xl', danger && 'text-rose-300')}>{left}</span>
    </div>
  );
}

function Confetti({ small }: { small?: boolean }) {
  const pieces = React.useMemo(
    () =>
      Array.from({ length: small ? 28 : 70 }, (_, k) => ({
        left: Math.random() * 100,
        delay: Math.random() * (small ? 0.3 : 1.2),
        dur: 1.6 + Math.random() * 1.6,
        color: ['#FF5B4A', '#FFC22E', '#22C99A', '#3D9BFF', '#a78bfa', '#ffffff'][k % 6],
        size: 8 + Math.random() * 8,
        round: k % 3 === 0,
      })),
    [small],
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-[71] overflow-hidden motion-reduce:hidden" aria-hidden>
      {pieces.map((p, k) => (
        <span
          key={k}
          className={cn('absolute -top-6 block', p.round ? 'rounded-full' : 'rounded-[2px]')}
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.round ? p.size : p.size * 1.6,
            background: p.color,
            animation: `confetti ${p.dur}s ${p.delay}s cubic-bezier(.2,.6,.4,1) forwards`,
          }}
        />
      ))}
    </div>
  );
}
