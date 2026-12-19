import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import * as React from 'react';
import { Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import type { MethodologyState } from '@/lib/domain';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { MethodologySection } from './MethodologySection';
import { programQuery } from './ProgramPicker';

/**
 * The session's methodology. When some children go through another program lesson today (a newcomer starting
 * from lesson 1, say), a tab per lesson lets the mentor open theirs as well.
 */
export function LessonMethodology({ lessonId, state }: { lessonId: string; state: MethodologyState }) {
  const prog = useQuery(programQuery(lessonId));
  const group = prog.data?.current ?? null;
  const tracks = new Map<number, string[]>();
  for (const k of prog.data?.students ?? []) if (k.number != null && k.number !== group) tracks.set(k.number, [...(tracks.get(k.number) ?? []), k.fullName]);
  const [sel, setSel] = React.useState<number | null>(null);
  const other = sel != null && tracks.has(sel) ? sel : null;
  const q = useQuery({
    queryKey: ['lesson-methodology', lessonId, other],
    queryFn: () => api<MethodologyState>(`/lessons/${lessonId}/methodology?number=${other}`),
    enabled: other != null,
  });

  if (!tracks.size || group == null) return <MethodologySection state={state} lessonId={lessonId} />;
  const tabs = [
    { n: null as number | null, label: tr('Урок {0} · группа', group) },
    ...[...tracks].sort((a, b) => a[0] - b[0]).map(([n, names]) => ({ n: n as number | null, label: tr('Урок {0} · {1}', n, firstNames(names)) })),
  ];
  return (
    <div className="grid gap-3">
      <div role="tablist" aria-label={tr('Уроки на занятии')} className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.n ?? 'group'}
            role="tab"
            type="button"
            aria-selected={t.n === other}
            onClick={() => setSel(t.n)}
            className={cn(
              'flex min-h-10 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors',
              t.n === other ? 'border-primary bg-primary-soft text-primary-soft-fg' : 'border-line bg-surface text-fg-muted hover:bg-surface-2',
            )}
          >
            {t.n != null && <Users className="size-4" />}
            {t.label}
          </button>
        ))}
      </div>
      {other == null ? (
        <MethodologySection state={state} lessonId={lessonId} />
      ) : q.data ? (
        <MethodologySection state={q.data} lessonId={lessonId} />
      ) : q.isError ? (
        <p className="text-sm text-danger">{(q.error as Error).message}</p>
      ) : (
        <Skeleton className="h-60 rounded-2xl" />
      )}
    </div>
  );
}

function firstNames(names: string[]) {
  const short = names.map((n) => n.split(/\s+/)[1] ?? n.split(/\s+/)[0]);
  return short.length > 3 ? `${short.slice(0, 3).join(', ')} +${short.length - 3}` : short.join(', ');
}
