import { Timer, X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import type { QuizQuestion } from '@/lib/domain';
import { cn } from '@/lib/utils';
import './quiz.css';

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
    timeUp: 'Уақыт бітті!',
    next: 'Келесі',
    finish: 'Нәтиже',
    won: 'жеңді!',
    draw: 'Тең түсті! Екі команда да мықты',
    again: 'Қайта ойнау',
    start: 'Бастаймыз!',
    rules: ['Командалар кезекпен жауап береді', 'Қате болса, екінші команда жауап бере алады', 'Әр дұрыс жауапқа бір кірпіш'],
    timer: 'Таймер',
    close: 'Жабу',
    ready: 'Дайынсыңдар ма?',
  },
  ru: {
    teams: ['Синяя команда', 'Жёлтая команда'],
    turn: 'Ход',
    right: ['Верно!', 'Молодцы!', 'Отлично!', 'В точку!'],
    wrong: 'Неверно!',
    steal: 'может ответить!',
    timeUp: 'Время вышло!',
    next: 'Дальше',
    finish: 'Итоги',
    won: 'победила!',
    draw: 'Ничья! Обе команды сильные',
    again: 'Сыграть снова',
    start: 'Начинаем!',
    rules: ['Команды отвечают по очереди', 'Ошиблись — может ответить вторая команда', 'За каждый верный ответ кирпичик'],
    timer: 'Таймер',
    close: 'Закрыть',
    ready: 'Готовы?',
  },
} as const;

/** Answer bricks: colour + shape, so a child who cannot read yet answers «the red circle». No team colours here: blue and yellow are the teams. */
const ANSWERS = [
  { c: '#dd3f2b', d: '#a72818', shape: <circle cx="20" cy="20" r="17" /> },
  { c: '#0f8a5c', d: '#07633f', shape: <rect x="4" y="4" width="32" height="32" rx="5" /> },
  { c: '#7440d2', d: '#50259c', shape: <path d="M20 3 38 35H2Z" stroke="#fff" strokeWidth="3" strokeLinejoin="round" /> },
  { c: '#c4307f', d: '#8c1c58', shape: <path d="M20 2 38 20 20 38 2 20Z" /> },
];
const TEAMS = [
  { body: '#1e7fe0', base: '#9fcbf7' },
  { body: '#ffc21a', base: '#ffe08a' },
];
const SECONDS = 25;
const STEAL_SECONDS = Math.ceil(SECONDS / 2);

interface Round {
  q: QuizQuestion;
  order: number[];
  /** options already tried, in the order of trying */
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

const INK = '#10204a';

function Robot({ team, happy }: { team: 0 | 1; happy: boolean }) {
  const { body, base } = TEAMS[team];
  const arm = (d: string, up: string, origin: string) => (
    <g className="qz-arm" style={{ '--up': up, transformOrigin: origin } as React.CSSProperties}>
      <path d={d} strokeWidth="8" />
      <path d={d} stroke={body} strokeWidth="4" />
    </g>
  );
  return (
    <svg viewBox="-14 0 92 74" className="qz-robot" aria-hidden>
      <g stroke={INK} strokeWidth="3" strokeLinecap="round">
        {arm('M8 34 L-6 50', '120deg', '100% 0')}
        {arm('M56 34 L70 50', '-120deg', '0 0')}
        <path d="M32 5v8" />
        <circle cx="32" cy="5" r="3.6" fill="#dd3f2b" />
        <rect x="8" y="12" width="48" height="42" rx="11" fill={body} />
        <rect x="14" y="19" width="36" height="19" rx="8" fill={INK} stroke="none" />
        <rect x="13" y="56" width="38" height="13" rx="6.5" fill={base} />
        {happy ? <path d="M22 44q10 9 20 0" fill="#fff" strokeLinejoin="round" /> : <path d="M25 46h14" />}
      </g>
      <g fill="#fff">
        <circle cx="24" cy="28.5" r="4.6" />
        <circle cx="40" cy="28.5" r="4.6" />
      </g>
      <g fill={INK}>
        <circle cx="22" cy="62.5" r="2.4" />
        <circle cx="32" cy="62.5" r="2.4" />
        <circle cx="42" cy="62.5" r="2.4" />
      </g>
    </svg>
  );
}

function MiniBrick({ team, x, y = 0 }: { team: 0 | 1; x: number; y?: number }) {
  return (
    <g fill={TEAMS[team].body} transform={`translate(${x} ${y})`}>
      <rect y="12" width="26" height="16" rx="2" />
      <rect x="3" y="7" width="7" height="6" />
      <rect x="15" y="7" width="7" height="6" />
    </g>
  );
}
/** Pictures for the three rules, in the order of WORDS.rules. */
const RULE_ICONS = [
  <svg key="turns" viewBox="0 0 60 34" aria-hidden>
    <MiniBrick team={0} x={2} />
    <MiniBrick team={1} x={32} />
  </svg>,
  <svg key="steal" viewBox="0 0 60 34" aria-hidden>
    <MiniBrick team={1} x={17} />
    <path d="M3 11 11 21M11 11 3 21" stroke="#dd3f2b" strokeWidth="4" strokeLinecap="round" />
  </svg>,
  <svg key="tower" viewBox="0 0 60 40" aria-hidden>
    <MiniBrick team={0} x={17} />
    <MiniBrick team={0} x={17} y={11} />
  </svg>,
];

/**
 * Full-screen class quiz for the projector: two teams take turns, a missed question can be stolen, a timer keeps the pace.
 * The score is a tower: the team's robot climbs one brick for every right answer.
 */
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
  const [count, setCount] = React.useState(3);
  const [left, setLeft] = React.useState(SECONDS);
  const [timerOn, setTimerOn] = React.useState(true);
  const [praise, setPraise] = React.useState(0);
  const [bump, setBump] = React.useState<0 | 1 | null>(null);
  const [timeUp, setTimeUp] = React.useState(false);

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
      setTimeUp(true);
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
        setBump(team);
        setPraise(Math.floor(Math.random() * w.right.length));
        setPhase('reveal');
      } else {
        sfx.wrong();
        const optionsLeft = r.q.options.length - r.picked.length - 1;
        if (phase === 'question' && optionsLeft > 1) {
          setPhase('steal');
          setLeft(STEAL_SECONDS);
        } else setPhase('reveal');
      }
    },
    [phase, r, answering, i, w.right.length],
  );

  const next = React.useCallback(() => {
    if (phase !== 'reveal') return;
    setBump(null);
    setTimeUp(false);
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

  const playing = phase === 'question' || phase === 'steal';
  const lead = scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1;
  const bars = Math.ceil((left / (phase === 'steal' ? STEAL_SECONDS : SECONDS)) * 5);
  // the tower must fit the screen even when one team answers everything
  const brickHeight = `calc(${Math.min(3.4, 19 / rounds.length)} * var(--u))`;

  const team = (k: 0 | 1) => {
    const mine = playing && answering === k;
    const scored = phase === 'reveal' && r.winner === k;
    const waits = (playing && !mine) || (phase === 'reveal' && r.winner === 1 - k);
    const up = mine || scored || (phase === 'final' && lead !== 1 - k);
    return (
      <section
        className={cn('qz-team', `qz-team-${k}`, up && 'is-up', waits && 'is-wait', phase === 'final' && lead === k && 'is-winner')}
        style={{ '--bh': brickHeight } as React.CSSProperties}
        aria-label={`${w.teams[k]}: ${scores[k]}`}
      >
        {mine && <p className="qz-say">{w.turn}!</p>}
        <Robot team={k} happy={up || phase === 'intro' || phase === 'countdown' || phase === 'final'} />
        {Array.from({ length: scores[k] }, (_, n) => {
          const floor = scores[k] - n; // the top brick is drawn first
          return <div key={floor} className={cn('qz-floor', bump === k && n === 0 && 'is-new')} />;
        })}
      </section>
    );
  };

  const brick = (opt: number) => {
    const pos = r.order.indexOf(opt);
    const style = ANSWERS[pos % ANSWERS.length];
    const text = t(r.q.options[opt]);
    const missed = playing && r.picked.includes(opt);
    return (
      <button
        key={opt}
        type="button"
        disabled={!playing || missed}
        onClick={() => answer(opt)}
        style={{ '--c': style.c, '--d': style.d } as React.CSSProperties}
        className={cn('qz-brick', text.length > 32 && 'is-long', missed && (r.picked[r.picked.length - 1] === opt ? 'is-off' : 'is-gone'))}
      >
        <svg viewBox="0 0 40 40" className="qz-shape" aria-hidden>
          {style.shape}
        </svg>
        <span className="qz-text">{text}</span>
        {playing ? (
          <span className="qz-key">{pos + 1}</span>
        ) : (
          <svg viewBox="0 0 40 40" className="qz-shape" aria-hidden>
            <path d="M7 21l9 9L34 11" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
    );
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className={cn('qz-stage', phase === 'reveal' && 'qz-reveal')}>
      <header className="qz-head">
        <p className="qz-title">{title}</p>
        <button type="button" onClick={() => setTimerOn((v) => !v)} title={`${w.timer} (T)`} aria-label={w.timer} aria-pressed={timerOn} className="qz-tool">
          <Timer />
        </button>
        <div className="qz-langs">
          {(['kk', 'ru'] as const).map((l) => (
            <button key={l} type="button" onClick={() => setLanguage(l)} aria-pressed={lang === l} className="qz-tool">
              {l === 'kk' ? 'Қаз' : 'Рус'}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} title="Esc" aria-label={w.close} className="qz-tool">
          <X />
        </button>
      </header>

      {team(0)}

      <main className="qz-main" lang={lang}>
        {phase === 'intro' && (
          <div className="qz-mid">
            <h2>{w.ready}</h2>
            <ul className="qz-rules">
              {w.rules.map((x, k) => (
                <li key={k}>
                  {RULE_ICONS[k]}
                  <span>{x}</span>
                </li>
              ))}
            </ul>
            <button type="button" autoFocus onClick={() => setPhase('countdown')} className="qz-go">
              {w.start}
            </button>
          </div>
        )}

        {phase === 'countdown' && (
          <div className="qz-mid">
            <span key={count} className="qz-count">
              {count || '!'}
            </span>
          </div>
        )}

        {r && (playing || phase === 'reveal') && (
          <>
            <div className="qz-board">
              <h2 className={cn(t(r.q.question).length > 44 && 'is-long')}>{t(r.q.question)}</h2>
              {playing && timerOn && (
                <div role="timer" aria-label={`${left}`} className={cn('qz-battery', bars < 2 && 'is-low')}>
                  <span>
                    {[1, 2, 3, 4, 5].map((k) => (
                      <i key={k} className={cn(k <= bars && 'is-full')} />
                    ))}
                  </span>
                </div>
              )}
            </div>
            {playing && <p className="qz-steal">{phase === 'steal' && `${w.teams[answering]} ${w.steal}`}</p>}
            {/* keyed by question: a brick that fell off must not animate again in the next one */}
            <div key={i} className={cn('qz-answers', playing && r.order.length > 3 && 'is-four')}>
              {playing ? r.order.map(brick) : brick(r.q.correct)}
              {phase === 'reveal' && (
                <div className="qz-fact">
                  <b>{r.winner != null ? `${w.right[praise]} ${w.teams[r.winner]} +1` : timeUp ? w.timeUp : w.wrong}</b>
                  {r.q.fact && <p>{t(r.q.fact)}</p>}
                  <button type="button" autoFocus onClick={next} className="qz-go">
                    {i + 1 >= rounds.length ? w.finish : w.next}
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {phase === 'final' && (
          <div className="qz-mid">
            <h2>{lead == null ? w.draw : `${w.teams[lead]} ${w.won}`}</h2>
            <h2 className="tabular">
              {scores[0]} : {scores[1]}
            </h2>
            <button type="button" autoFocus onClick={restart} className="qz-go">
              {w.again}
            </button>
          </div>
        )}
      </main>

      {team(1)}

      <footer className="qz-plate">
        <span className="qz-name qz-name-0">{w.teams[0]}</span>
        {phase !== 'intro' && (
          <div className="qz-dots" role="img" aria-label={`${Math.min(i + 1, rounds.length)} / ${rounds.length}`}>
            {rounds.map((x, k) => {
              const done = k < i || (k === i && (phase === 'reveal' || phase === 'final'));
              return <i key={k} className={done ? (x.winner == null ? 'is-none' : `is-${x.winner}`) : k === i ? 'is-now' : undefined} />;
            })}
          </div>
        )}
        <span className="qz-name qz-name-1">{w.teams[1]}</span>
      </footer>
    </div>,
    document.body,
  );
}
