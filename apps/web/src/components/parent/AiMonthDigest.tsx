import { useQuery } from '@tanstack/react-query';
import { Lightbulb, Sparkles, Star } from 'lucide-react';
import * as React from 'react';
import { Segmented } from '@/components/ui/data';
import { Card, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { getLang, tr } from '@/lib/i18n';

type Digest =
  | { empty: true }
  | {
      empty: false;
      summary: string;
      highlights: string[];
      tips: string[];
      stats?: { lessons: number; present: number; missed: number };
      generatedAt: string;
    };

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * «Итоги месяца» for parents: the AI reads the month's lessons, attendance and the mentor's sent reports
 * and writes a short warm summary with what went well and what to try at home. Only the first name goes to the model.
 */
export function AiMonthDigest({ childId, childName }: { childId: string; childName: string }) {
  const lang = getLang();
  const now = new Date();
  const thisMonth = monthKey(now);
  const lastMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  // in the first days of a month there is little to say yet — start with the previous one
  const [month, setMonth] = React.useState(now.getDate() <= 5 ? lastMonth : thisMonth);

  const status = useQuery({
    queryKey: ['ai-parent-status'],
    queryFn: () => api<{ enabled: boolean }>('/ai/parent/status'),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const q = useQuery({
    queryKey: ['parent', 'digest', childId, month, lang],
    queryFn: () => api<Digest>(`/ai/parent/children/${childId}/digest`, { query: { month, lang } }),
    enabled: !!status.data?.enabled,
    staleTime: 60 * 60_000,
    retry: false,
  });
  if (!status.data?.enabled || q.isError) return null;
  const d = q.data;
  const first = childName.split(' ')[0];

  return (
    <Card className="ai-aurora mt-6 overflow-hidden p-4 sm:p-5" aria-busy={q.isLoading}>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-violet-500 text-white shadow-brand">
          <Sparkles className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold leading-tight text-fg">{tr('Итоги месяца')}</h2>
          <p className="text-xs text-fg-subtle">{tr('ИИ собрал по отчётам ментора')}</p>
        </div>
        <Segmented
          size="sm"
          value={month}
          onChange={setMonth}
          options={[
            { value: lastMonth, label: tr('Прошлый') },
            { value: thisMonth, label: tr('Этот') },
          ]}
        />
      </div>

      {q.isLoading || !d ? (
        <div className="mt-4 grid gap-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      ) : d.empty ? (
        <p className="mt-4 text-sm text-fg-muted">{tr('В этом месяце у {0} ещё не было занятий с отчётами — итоги появятся после первых уроков.', first)}</p>
      ) : (
        <div className="mt-4 grid gap-4">
          {d.stats && (
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                [tr('занятий'), d.stats.lessons],
                [tr('посещено'), d.stats.present],
                [tr('пропущено'), d.stats.missed],
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-xl bg-surface/70 px-2 py-2">
                  <div className="tabular text-xl font-extrabold text-fg">{v}</div>
                  <div className="text-xs text-fg-subtle">{label}</div>
                </div>
              ))}
            </div>
          )}
          <p className="text-[15px] leading-relaxed text-fg">{d.summary}</p>
          {d.highlights.length > 0 && (
            <ul className="grid gap-1.5">
              {d.highlights.map((h, i) => (
                <li key={i} className="flex gap-2 text-sm text-fg-muted">
                  <Star className="mt-0.5 size-4 shrink-0 text-warning" /> {h}
                </li>
              ))}
            </ul>
          )}
          {d.tips.length > 0 && (
            <div className="rounded-xl bg-surface/70 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-fg">
                <Lightbulb className="size-4 text-brand-500" /> {tr('Что можно сделать дома')}
              </div>
              <ul className="grid list-disc gap-1 pl-5 text-sm text-fg-muted">
                {d.tips.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
