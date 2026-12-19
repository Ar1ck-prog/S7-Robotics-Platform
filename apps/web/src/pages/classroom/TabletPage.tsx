import { AppWindow, ChevronLeft, ChevronRight, ExternalLink, Loader2, Maximize2, TriangleAlert, WifiOff } from 'lucide-react';
import * as React from 'react';
import { io, type Socket } from 'socket.io-client';
import { HlsVideo, PageCanvas } from '@/components/methodology/ProtectedViewer';
import { Button } from '@/components/ui/button';
import { appIntent, CLASS_APPS, type TabletScreen } from '@/lib/classroom';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * Classroom tablet («Класс» mode). Opened once at /tablet, paired with a 6-digit code, then it just follows the mentor:
 * methodology and uploaded files arrive as watermarked pages (no download, no original file), links and apps as one big button.
 */
const KEY = 's7.tablet';

async function tabletFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem(KEY);
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-Tablet-Token': token } : {}) },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const m = (data as { message?: string | string[] } | null)?.message;
    const err = new Error(Array.isArray(m) ? m.join('\n') : m || tr('Нет связи с сервером')) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export default function TabletPage() {
  const [token, setToken] = React.useState(() => localStorage.getItem(KEY));
  React.useEffect(() => {
    document.title = 'S7 Robotics · Класс';
  }, []);
  if (!token) return <PairScreen onPaired={(t) => (localStorage.setItem(KEY, t), setToken(t))} />;
  return <Classroom token={token} onUnpaired={() => (localStorage.removeItem(KEY), setToken(null))} />;
}

function Shell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <main
      className={cn('fixed inset-0 flex select-none flex-col overflow-hidden bg-slate-950 text-white', className)}
      onContextMenu={(e) => e.preventDefault()}
      style={{ WebkitTouchCallout: 'none' } as React.CSSProperties}
    >
      {children}
    </main>
  );
}

function PairScreen({ onPaired }: { onPaired: (token: string) => void }) {
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await tabletFetch<{ token: string }>('/classroom/device/pair', { method: 'POST', body: JSON.stringify({ code }) });
      onPaired(r.token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const press = (d: string) => setCode((c) => (d === '⌫' ? c.slice(0, -1) : c.length < 6 ? c + d : c));
  return (
    <Shell className="items-center justify-center gap-6 bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950 p-6">
      <div className="text-center">
        <div className="text-sm font-bold uppercase tracking-[0.3em] text-sky-300">S7 Robotics · {tr('Класс')}</div>
        <h1 className="mt-2 text-3xl font-extrabold">{tr('Подключение планшета')}</h1>
        <p className="mt-2 text-white/60">{tr('Введите 6-значный код, который показал администратор')}</p>
      </div>
      <div className="flex gap-2" aria-live="polite">
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className={cn(
              'grid h-16 w-12 place-items-center rounded-xl border-2 text-3xl font-extrabold',
              code[i] ? 'border-sky-400 bg-white/10' : 'border-white/15',
            )}
          >
            {code[i] ?? ''}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((d, i) =>
          d ? (
            <button
              key={i}
              type="button"
              onClick={() => press(d)}
              className="h-16 w-20 rounded-2xl bg-white/10 text-2xl font-bold transition-colors active:bg-white/25"
              aria-label={d === '⌫' ? tr('Стереть') : d}
            >
              {d}
            </button>
          ) : (
            <span key={i} />
          ),
        )}
      </div>
      {error && <p className="max-w-sm text-center text-sm text-rose-300">{error}</p>}
      <Button size="xl" className="w-72" disabled={code.length !== 6} loading={busy} onClick={submit}>
        {tr('Подключить')}
      </Button>
    </Shell>
  );
}

function Classroom({ token, onUnpaired }: { token: string; onUnpaired: () => void }) {
  const [name, setName] = React.useState('');
  const [screen, setScreen] = React.useState<TabletScreen | null>(null);
  const [online, setOnline] = React.useState(false);
  const socketRef = React.useRef<Socket | null>(null);

  React.useEffect(() => {
    const s = io('/classroom', { path: '/socket.io', transports: ['websocket', 'polling'], auth: { tablet: token }, reconnectionDelayMax: 5_000 });
    socketRef.current = s;
    s.on('connect', () => setOnline(true));
    s.on('disconnect', () => setOnline(false));
    s.on('hello', (p: { name: string }) => setName(p.name));
    s.on('screen', (p: TabletScreen) => setScreen(p));
    s.on('unpaired', onUnpaired);
    s.on('auth_error', () => {
      // make sure it is really unpaired, not just a server restart
      tabletFetch('/classroom/device/me').catch((e: Error & { status?: number }) => e.status === 401 && onUnpaired());
    });
    return () => {
      s.disconnect();
    };
  }, [token, onUnpaired]);

  // keep the screen on while a lesson goes (Android Chrome / Samsung Internet)
  const lock = React.useRef<{ release: () => Promise<void> } | null>(null);
  const wake = React.useCallback(async () => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
      if (nav.wakeLock && !lock.current) lock.current = await nav.wakeLock.request('screen');
    } catch {
      /* not supported */
    }
  }, []);
  React.useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        lock.current = null;
        void wake();
        // back from SPIKE/WeDo: make sure we are still connected
        if (socketRef.current && !socketRef.current.connected) socketRef.current.connect();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [wake]);

  const [full, setFull] = React.useState(!!document.fullscreenElement);
  React.useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const goFull = () => {
    void wake();
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <Shell>
      <div className="flex-1 overflow-hidden" onPointerDown={() => void wake()}>
        {!screen ? (
          <Centered>
            <Loader2 className="size-10 animate-spin text-white/50" />
          </Centered>
        ) : screen.type === 'idle' ? (
          <Idle name={name} />
        ) : screen.type === 'message' ? (
          <Centered className="bg-gradient-to-br from-sky-600 to-indigo-700 p-10">
            <p className="max-w-4xl text-center text-5xl font-extrabold leading-tight md:text-6xl">{screen.text}</p>
          </Centered>
        ) : screen.type === 'link' ? (
          <Centered className="gap-6 bg-gradient-to-br from-slate-900 to-sky-950 p-10 text-center">
            <div className="text-white/60">{tr('Ментор открыл ссылку')}</div>
            <div className="text-4xl font-extrabold">{screen.title}</div>
            <a
              href={screen.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-20 items-center gap-3 rounded-3xl bg-sky-500 px-12 text-2xl font-extrabold shadow-xl shadow-sky-500/30 active:scale-95"
            >
              <ExternalLink className="size-7" /> {tr('Открыть')}
            </a>
          </Centered>
        ) : screen.type === 'app' ? (
          <Centered className="gap-8 bg-gradient-to-br from-slate-900 to-slate-800 p-10 text-center">
            <div className="text-white/60">{tr('Открываем приложение')}</div>
            <a
              href={appIntent(screen.app)}
              className="grid size-56 place-items-center rounded-[48px] text-slate-950 shadow-2xl active:scale-95"
              style={{ background: CLASS_APPS[screen.app].color }}
            >
              <span className="grid justify-items-center gap-2">
                <AppWindow className="size-16" />
                <span className="text-3xl font-extrabold">{CLASS_APPS[screen.app].title}</span>
              </span>
            </a>
            <div className="text-2xl font-bold">{tr('Нажми на кнопку 👆')}</div>
          </Centered>
        ) : (
          <MaterialView key={`${screen.source}:${screen.id}`} screen={screen} name={name} />
        )}
      </div>

      <footer className="flex items-center gap-3 border-t border-white/10 bg-black/60 px-4 py-1.5 text-xs text-white/60">
        <span className="font-semibold text-white/80">{name || '…'}</span>
        {online ? (
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-emerald-400" /> {tr('на связи')}
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-amber-300">
            <WifiOff className="size-3.5" /> {tr('нет связи, переподключаемся…')}
          </span>
        )}
        <span className="ml-auto">S7 Robotics · {tr('Класс')}</span>
        {!full && (
          <button type="button" onClick={goFull} className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-white/80">
            <Maximize2 className="size-3.5" /> {tr('Во весь экран')}
          </button>
        )}
      </footer>
    </Shell>
  );
}

function Centered({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex h-full w-full flex-col items-center justify-center', className)}>{children}</div>;
}

function Idle({ name }: { name: string }) {
  return (
    <Centered className="gap-4 bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950">
      <div className="relative">
        <div className="absolute inset-0 -m-6 animate-pulse rounded-full bg-sky-500/20 blur-2xl" aria-hidden />
        <img src="/logo.svg" alt="" className="relative size-24 opacity-90" onError={(e) => (e.currentTarget.style.display = 'none')} />
      </div>
      <div className="text-4xl font-extrabold">{name}</div>
      <div className="text-xl text-white/60">{tr('Ждём ментора…')}</div>
    </Centered>
  );
}

type Session = { kind: 'document' | 'image' | 'video' | null; pages: number; urls: string[]; hls?: string; ttl: number };

function MaterialView({ screen, name }: { screen: Extract<TabletScreen, { type: 'material' }>; name: string }) {
  const [session, setSession] = React.useState<Session | null>(null);
  const [error, setError] = React.useState('');
  const [page, setPage] = React.useState(screen.page);

  const load = React.useCallback(async () => {
    try {
      setSession(await tabletFetch<Session>('/classroom/device/session'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  // links live ~60 s: renew them quietly before they expire
  React.useEffect(() => {
    void load();
    const t = setInterval(load, Math.max(15, (session?.ttl ?? 60) - 15) * 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, session?.ttl]);

  // the mentor flipped the page for everyone
  React.useEffect(() => setPage(screen.page), [screen.page, screen.seq]);

  const pages = session?.pages ?? 0;
  const go = (d: number) => setPage((p) => Math.min(Math.max(1, p + d), Math.max(1, pages)));
  const touch = React.useRef<number | null>(null);

  if (error)
    return (
      <Centered className="gap-3 p-6 text-center">
        <TriangleAlert className="size-8 text-amber-300" />
        <p>{error}</p>
        <Button variant="secondary" onClick={load}>
          {tr('Повторить')}
        </Button>
      </Centered>
    );
  if (!session)
    return (
      <Centered>
        <Loader2 className="size-10 animate-spin text-white/50" />
      </Centered>
    );
  if (session.kind === 'video' && session.hls)
    return (
      <div className="h-full w-full">
        <HlsVideo src={session.hls} autoPlay mark={`S7 Robotics · ${name}`} />
      </div>
    );

  return (
    <div
      className="relative flex h-full w-full items-center justify-center"
      onDragStart={(e) => e.preventDefault()}
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      {pages > 0 && session.urls[page - 1] ? (
        <PageCanvas key={`${screen.id}-${page}`} src={session.urls[page - 1]} label={tr('Страница {0} из {1}', page, pages)} onError={load} />
      ) : (
        <span className="text-white/60">{tr('Нет страниц')}</span>
      )}
      {/* shield: a long press hits this, not the picture */}
      <div className="absolute inset-0" aria-hidden />
      <div className="absolute right-3 top-3 max-w-[50%] truncate rounded-full bg-black/55 px-3 py-1 text-sm font-semibold backdrop-blur">{screen.title}</div>
      {pages > 1 && (
        <>
          <button
            type="button"
            aria-label={tr('Предыдущая страница')}
            disabled={page <= 1}
            onClick={() => go(-1)}
            className="absolute bottom-4 left-4 grid size-14 place-items-center rounded-full bg-black/55 backdrop-blur disabled:opacity-30"
          >
            <ChevronLeft className="size-7" />
          </button>
          <div className="tabular absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-4 py-1.5 text-lg font-bold backdrop-blur">
            {page} / {pages}
          </div>
          <button
            type="button"
            aria-label={tr('Следующая страница')}
            disabled={page >= pages}
            onClick={() => go(1)}
            className="absolute bottom-4 right-4 grid size-14 place-items-center rounded-full bg-black/55 backdrop-blur disabled:opacity-30"
          >
            <ChevronRight className="size-7" />
          </button>
        </>
      )}
    </div>
  );
}
