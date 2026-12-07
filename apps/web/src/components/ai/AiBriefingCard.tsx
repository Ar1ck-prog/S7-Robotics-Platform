import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, RefreshCw, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/surface';
import { api, ApiError } from '@/lib/api';
import { type Briefing, useAi } from '@/lib/ai';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { getLang, tr } from '@/lib/i18n';

const TONE: Record<Briefing['items'][number]['tone'], { dot: string; label: string }> = {
  danger: { dot: 'bg-danger', label: tr('Срочно') },
  warning: { dot: 'bg-warning', label: tr('Внимание') },
  info: { dot: 'bg-info', label: tr('К сведению') },
  success: { dot: 'bg-success', label: tr('Хорошо') },
};

/** The morning briefing: the assistant reads the centre's numbers (no names) and says what matters today. */
export function AiBriefingCard() {
  const ai = useAi();
  const qc = useQueryClient();
  const lang = getLang(); // the briefing is written in the interface language
  const q = useQuery({
    queryKey: ['ai-briefing', lang],
    queryFn: () => api<Briefing>('/ai/briefing', { query: { lang } }),
    enabled: ai.enabled,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: () => api<Briefing>('/ai/briefing', { query: { refresh: 1, lang } }),
    onSuccess: (b) => qc.setQueryData(['ai-briefing', lang], b),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Не удалось обновить')),
  });
  if (!ai.enabled) return null;
  const b = q.data;

  return (
    <Card className="ai-aurora relative mb-5 overflow-hidden p-4 sm:p-5" aria-busy={q.isLoading || refresh.isPending}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-400 to-violet-500 text-white shadow-brand">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold leading-tight">{tr('Сводка на сегодня')}</h2>
          <p className="text-xs text-fg-subtle">
            {b ? tr('ИИ-помощник · по цифрам центра на {0}', time(b.generatedAt)) : tr('ИИ-помощник читает цифры центра…')}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr('Обновить сводку')}
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending || q.isLoading}
          title={tr('Обновить')}
        >
          <RefreshCw className={cn(refresh.isPending && 'animate-spin')} />
        </Button>
      </div>

      {q.isLoading ? (
        <div className="mt-4 grid gap-2.5">
          <Skeleton className="h-5 w-2/3" />
          <div className="grid gap-2 sm:grid-cols-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        </div>
      ) : q.isError || !b ? (
        <p className="mt-3 text-sm text-fg-muted">
          {tr('Сводка сейчас недоступна.')}{' '}
          <button type="button" className="font-semibold text-primary hover:underline" onClick={() => void q.refetch()}>
            {tr('Повторить')}
          </button>
        </p>
      ) : (
        <>
          <p className="mt-3 text-base font-semibold text-fg">{b.headline}</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {b.items.map((it, i) => (
              <li
                key={i}
                className="flex flex-col rounded-xl border border-line bg-surface/80 p-3 backdrop-blur-sm animate-rise"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="flex items-center gap-2">
                  <span className={cn('size-2 shrink-0 rounded-full', TONE[it.tone].dot)} aria-hidden />
                  <span className="sr-only">{TONE[it.tone].label}:</span>
                  <span className="text-sm font-bold">{it.title}</span>
                </div>
                <p className="mt-1 text-[13px] leading-snug text-fg-muted">{it.text}</p>
                {it.link && (
                  <Link to={it.link} className="mt-auto inline-flex items-center gap-1 pt-2 text-xs font-semibold text-primary hover:underline">
                    {tr('Открыть')} <ArrowRight className="size-3" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
