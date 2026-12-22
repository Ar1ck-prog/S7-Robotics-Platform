import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Loader2, Maximize2, Minimize2, ShieldCheck, TriangleAlert } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import type { MaterialKind, MediaSession } from '@/lib/domain';
import { cn } from '@/lib/utils';
import { numberLocale, tr } from '@/lib/i18n';

/**
 * Protected methodology viewer.
 * Pages arrive as watermarked images through personal URLs that expire in ~60 s; the viewer silently renews them.
 * No download button, no context menu, no drag, not printable. The original file never reaches the browser.
 * On tablets (touch screens) the viewer goes full screen by itself: on the first tap, or right away when it was
 * opened by a tap (switching materials). Browsers allow full screen only from a tap, so a page load alone can't.
 */
const isTouchScreen = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
const fsElement = () => document.fullscreenElement ?? (document as FsDocument).webkitFullscreenElement ?? null;
export function ProtectedViewer({
  materialId,
  groupLessonId,
  kind,
  title,
  className,
  openedByTap = true,
}: {
  materialId: string;
  groupLessonId?: string;
  kind: MaterialKind;
  title?: string;
  className?: string;
  /** false: the viewer is just a part of the page, so on a tablet it waits for a tap before going full screen */
  openedByTap?: boolean;
}) {
  const session = useQuery({
    queryKey: ['media-session', materialId, groupLessonId],
    queryFn: () => api<MediaSession>('/media/session', { method: 'POST', body: { materialId, groupLessonId } }),
    // renew links before they expire; never cache them
    refetchInterval: (q) => Math.max(15, (q.state.data?.ttl ?? 60) - 15) * 1000,
    refetchOnWindowFocus: true,
    gcTime: 0,
    staleTime: 0,
  });
  const [page, setPage] = React.useState(1);
  const [full, setFull] = React.useState(false);
  // no Fullscreen API (iPhone Safari): the viewer covers the window instead
  const [pseudo, setPseudo] = React.useState(false);
  const touchScreen = React.useMemo(isTouchScreen, []);
  // bumps when a page failed and fresh links arrived, so the page is drawn again
  const [retry, setRetry] = React.useState(0);
  const failures = React.useRef(new Map<number, number>());
  const rootRef = React.useRef<HTMLDivElement>(null);
  const s = session.data;
  const pages = s?.pages ?? 0;

  React.useEffect(() => setPage(1), [materialId]);

  // Pages already loaded stay in memory, so flipping back is instant; the next two load ahead of time.
  // Kept only for this viewer (no disk cache: the server answers no-store), cleared when the material changes.
  const images = React.useRef(new Map<number, Promise<HTMLImageElement>>());
  const urls = s?.urls;
  React.useEffect(() => images.current.clear(), [materialId, groupLessonId]);
  const loadPage = React.useCallback(
    (n: number) => {
      const cached = images.current.get(n);
      if (cached) return cached;
      const url = urls?.[n - 1];
      if (!url) return null;
      const p = new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('page'));
        img.src = url;
      });
      // a failed page (an expired link, a network blip) is fetched again next time
      p.catch(() => images.current.delete(n));
      images.current.set(n, p);
      return p;
    },
    [urls],
  );
  React.useEffect(() => {
    if (!pages) return;
    const current = loadPage(page);
    if (!current) return;
    let alive = true;
    // warm up the next pages once the current one is on screen (each one is a logged view)
    void current
      .then(() => {
        if (!alive) return;
        for (const n of [page + 1, page + 2, page - 1]) if (n >= 1 && n <= pages) void loadPage(n)?.catch(() => undefined);
        // drop pages far from the current one to keep memory low on phones
        for (const n of images.current.keys()) if (Math.abs(n - page) > 4) images.current.delete(n);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [page, pages, loadPage]);

  const go = React.useCallback((delta: number) => setPage((p) => Math.min(Math.max(1, p + delta), Math.max(1, pages))), [pages]);

  React.useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') (e.preventDefault(), go(1));
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') (e.preventDefault(), go(-1));
      // block "save page" / "print" while the viewer is focused
      if ((e.ctrlKey || e.metaKey) && ['s', 'p'].includes(e.key.toLowerCase())) e.preventDefault();
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, [go]);

  React.useEffect(() => {
    const onFs = () => setFull(fsElement() === rootRef.current);
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
    };
  }, []);

  const entering = React.useRef(false);
  const enterFull = React.useCallback(() => {
    const el = rootRef.current as FsElement | null;
    if (!el || fsElement() || entering.current) return;
    const req = el.requestFullscreen ?? el.webkitRequestFullscreen;
    if (!req) return setPseudo(true);
    entering.current = true;
    Promise.resolve(req.call(el))
      .finally(() => (entering.current = false))
      .then(() => {
        // slides and LEGO instructions are landscape: turn the tablet's picture sideways where the browser allows it
        const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        if (touchScreen) void o?.lock?.('landscape').catch(() => undefined);
      })
      .catch(() => setPseudo(true));
  }, [touchScreen]);

  const toggleFull = () => {
    if (pseudo) return setPseudo(false);
    const d = document as FsDocument;
    if (fsElement()) void (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d);
    else enterFull();
  };

  // opened by a tap on a tablet (a material tab): the tap still counts, so go full screen at once
  React.useEffect(() => {
    const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (openedByTap && touchScreen && ua?.isActive) enterFull();
  }, [openedByTap, touchScreen, enterFull]);

  React.useEffect(() => {
    if (!pseudo) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPseudo(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pseudo]);

  const big = full || pseudo;

  // swipe on phones
  const touch = React.useRef<number | null>(null);

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onClickCapture={() => {
        // tablets: the first tap on the material opens it full screen
        if (touchScreen && !fsElement() && !pseudo) enterFull();
      }}
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
      className={cn(
        'protected group/viewer relative flex flex-col overflow-hidden rounded-2xl bg-slate-950 text-white outline-none ring-brand-500 focus-visible:ring-2',
        big && 'rounded-none',
        pseudo && 'fixed inset-0 z-[100]',
        className,
      )}
      aria-label={title ? tr('Методика: {0}', title) : tr('Методика')}
    >
      <div className={cn('relative flex min-h-56 flex-1 items-center justify-center', big ? 'h-full' : 'aspect-video')}>
        {session.isLoading ? (
          <Loader2 className="size-7 animate-spin text-white/60" />
        ) : session.isError ? (
          <div className="grid place-items-center gap-2 p-6 text-center text-sm text-white/80">
            <TriangleAlert className="size-6 text-warning" />
            {(session.error as Error).message}
            <Button size="sm" variant="secondary" onClick={() => session.refetch()}>
              {tr('Повторить')}
            </Button>
          </div>
        ) : s && s.status !== 'ready' ? (
          <div className="grid place-items-center gap-2 p-6 text-center text-sm text-white/80">
            <Loader2 className="size-6 animate-spin" />
            {tr('Материал ещё обрабатывается. Обычно это занимает до минуты.')}
          </div>
        ) : kind === 'video' && s?.hls ? (
          <ProtectedVideo src={s.hls} />
        ) : s && pages > 0 ? (
          <>
            <PageCanvas
              key={`${materialId}-${page}-${retry}`}
              load={() => loadPage(page)}
              label={tr('Страница {0} из {1}', page, pages)}
              onError={() => {
                const n = (failures.current.get(page) ?? 0) + 1;
                failures.current.set(page, n);
                if (n <= 3) void session.refetch().then(() => setRetry((r) => r + 1));
              }}
            />
            {/* transparent shield: long-press / right click hit this, not the image */}
            <div className="absolute inset-0" aria-hidden />
            <button
              type="button"
              aria-label={tr('Предыдущая страница')}
              disabled={page <= 1}
              onClick={() => go(-1)}
              className="absolute inset-y-0 left-0 flex w-1/5 items-center justify-start pl-3 opacity-0 transition-opacity disabled:hidden group-hover/viewer:opacity-100"
            >
              <span className="grid size-10 place-items-center rounded-full bg-black/45 backdrop-blur">
                <ChevronLeft className="size-5" />
              </span>
            </button>
            <button
              type="button"
              aria-label={tr('Следующая страница')}
              disabled={page >= pages}
              onClick={() => go(1)}
              className="absolute inset-y-0 right-0 flex w-1/5 items-center justify-end pr-3 opacity-0 transition-opacity disabled:hidden group-hover/viewer:opacity-100"
            >
              <span className="grid size-10 place-items-center rounded-full bg-black/45 backdrop-blur">
                <ChevronRight className="size-5" />
              </span>
            </button>
          </>
        ) : (
          <span className="text-sm text-white/60">{tr('Нет страниц')}</span>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-white/10 bg-black/40 px-3 py-2 text-xs">
        <ShieldCheck className="size-4 shrink-0 text-brand-300" />
        <span className="hidden truncate text-white/70 sm:inline">{tr('Защищённый просмотр · водяной знак · просмотры фиксируются')}</span>
        <div className="ml-auto flex items-center gap-1">
          {kind !== 'video' && pages > 0 && (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label={tr('Назад')}
                disabled={page <= 1}
                onClick={() => go(-1)}
              >
                <ChevronLeft />
              </Button>
              <span className="tabular min-w-14 text-center font-semibold">
                {page} / {pages}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label={tr('Вперёд')}
                disabled={page >= pages}
                onClick={() => go(1)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            className="text-white hover:bg-white/10 hover:text-white"
            aria-label={big ? tr('Выйти из полноэкранного режима') : tr('Во весь экран')}
            onClick={(e) => {
              e.stopPropagation();
              toggleFull();
            }}
          >
            {big ? <Minimize2 /> : <Maximize2 />}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Draws the watermarked page into a <canvas> instead of an <img>: no "Save image as", no drag-out,
 * and the picture is not kept as a separate file in the page.
 */
export function PageCanvas({
  src,
  load,
  label,
  onError,
}: {
  /** a page URL, or a loader that may hand back an image already in memory */
  src?: string;
  load?: () => Promise<HTMLImageElement> | null;
  label: string;
  onError: () => void;
}) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    let alive = true;
    const draw = (img: HTMLImageElement) => {
      const c = ref.current;
      if (!alive || !c) return;
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')?.drawImage(img, 0, 0);
      setLoading(false);
    };
    const pending =
      load?.() ??
      (src
        ? new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
          })
        : null);
    if (!pending) return;
    pending.then(draw, () => alive && onError());
    return () => {
      alive = false;
    };
    // a new URL for the same page (token renewal) must not redraw
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      {loading && <Loader2 className="absolute size-7 animate-spin text-white/60" />}
      <canvas
        ref={ref}
        role="img"
        aria-label={label}
        className={cn('pointer-events-none max-h-full max-w-full select-none object-contain', loading && 'opacity-0')}
      />
    </>
  );
}

/** HLS video with a moving personal watermark overlay (video frames are not re-encoded per viewer). */
function ProtectedVideo({ src }: { src: string }) {
  const user = useUser();
  return <HlsVideo src={src} mark={`${user.fullName} · ${user.phone} · ${new Date().toLocaleString(numberLocale(), { dateStyle: 'short', timeStyle: 'short' })}`} />;
}

/** HLS player with a floating watermark line (shared with the classroom tablets). */
export function HlsVideo({ src, mark, autoPlay }: { src: string; mark: string; autoPlay?: boolean }) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const [pos, setPos] = React.useState({ x: 10, y: 12 });

  React.useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let destroy: (() => void) | undefined;
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
    } else {
      void import('hls.js').then(({ default: Hls }) => {
        if (!Hls.isSupported()) return;
        const hls = new Hls({
          xhrSetup: (xhr) => {
            xhr.withCredentials = false;
          },
        });
        hls.loadSource(src);
        hls.attachMedia(video);
        destroy = () => hls.destroy();
      });
    }
    return () => destroy?.();
  }, [src]);

  React.useEffect(() => {
    const t = setInterval(() => setPos({ x: 5 + Math.random() * 55, y: 8 + Math.random() * 70 }), 7000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="relative h-full w-full">
      <video
        ref={ref}
        controls
        autoPlay={autoPlay}
        playsInline
        controlsList="nodownload noplaybackrate"
        disablePictureInPicture
        className="h-full w-full bg-black object-contain"
        onContextMenu={(e) => e.preventDefault()}
      />
      <div
        className="pointer-events-none absolute select-none whitespace-nowrap rounded bg-black/25 px-2 py-1 text-xs font-semibold text-white/55 transition-all duration-1000"
        style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
        aria-hidden
      >
        {mark}
      </div>
    </div>
  );
}
