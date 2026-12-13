import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { CheckCircle2, ScrollText, ShieldX } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/data';
import { Field, NativeSelect } from '@/components/ui/form';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { AI_KEY, type AccessLogRow, fetchDataAccess, fmtMs, LEVEL_LABEL, PROFILES, SOURCE_LABEL } from '@/lib/ai-access';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { tr } from '@/lib/i18n';

const PAGE = 50;

/** Who asked the AI for what data and whether it was allowed. Shows userName only, never record contents. */
export default function AccessLogPage() {
  const [profile, setProfile] = React.useState('');
  const [allowed, setAllowed] = React.useState('');
  const [tool, setTool] = React.useState('');
  const meta = useQuery({ queryKey: [AI_KEY, 'overview'], queryFn: fetchDataAccess, staleTime: 60_000 });
  const q = useInfiniteQuery({
    queryKey: [AI_KEY, 'log', profile, allowed, tool],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: String(PAGE) });
      if (profile) p.set('profile', profile);
      if (allowed) p.set('allowed', allowed);
      if (tool) p.set('tool', tool);
      if (pageParam) p.set('before', pageParam);
      return api<AccessLogRow[]>(`/ai-admin/data-access/log?${p}`);
    },
    getNextPageParam: (last) => (last.length >= PAGE ? last[last.length - 1].createdAt : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];
  const cats = meta.data?.labels.categories;
  const fmt = dateTime;

  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <Card className="grid gap-3 p-4 sm:grid-cols-3 sm:p-5">
        <Field label={tr('Профиль')}>
          <NativeSelect value={profile} onChange={(e) => setProfile(e.target.value)}>
            <option value="">{tr('Все профили')}</option>
            {PROFILES.map((p) => (
              <option key={p} value={p}>
                {meta.data?.labels.profiles[p] ?? p}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={tr('Результат')}>
          <NativeSelect value={allowed} onChange={(e) => setAllowed(e.target.value)}>
            <option value="">{tr('Любой')}</option>
            <option value="true">{tr('Разрешено')}</option>
            <option value="false">{tr('Заблокировано')}</option>
          </NativeSelect>
        </Field>
        <Field label={tr('Инструмент')}>
          <NativeSelect value={tool} onChange={(e) => setTool(e.target.value)}>
            <option value="">{tr('Все инструменты')}</option>
            {meta.data?.tools.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </Card>

      {q.isLoading ? (
        <div className="grid gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ScrollText />}
            title={tr('Обращений к данным нет')}
            description={tr('Здесь появятся запросы ИИ к данным с выбранными фильтрами.')}
          />
        </Card>
      ) : (
        <ul className="grid gap-2" aria-label={tr('Журнал доступа ИИ к данным')}>
          {rows.map((r) => (
            <li
              key={r.id}
              className="grid gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-3 text-sm sm:grid-cols-[9.5rem_minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-3"
            >
              <span className="text-xs tabular-nums text-fg-subtle sm:text-[13px]">{fmt(r.createdAt)}</span>
              <div className="min-w-0">
                <p className="break-all font-mono text-[12.5px] font-semibold">{r.tool}</p>
                <p className="text-xs text-fg-subtle">
                  {r.category ? (cats?.[r.category] ?? r.category) : '—'}
                  {r.level ? ` · ${LEVEL_LABEL[r.level]}` : ''}
                  {r.allowed ? ` · ${tr('записей')}: ${r.records} · ${fmtMs(r.durationMs)}` : ''}
                </p>
                {!r.allowed && r.reason && <p className="text-xs text-danger">{r.reason}</p>}
              </div>
              <div className="min-w-0 text-xs text-fg-subtle">
                <p className="truncate">{meta.data?.labels.profiles[r.profile] ?? r.profile}</p>
                <p className="truncate">
                  {SOURCE_LABEL[r.source] ?? r.source} · {r.userName ?? tr('без пользователя')}
                </p>
              </div>
              {r.allowed ? (
                <Badge tone="success" className="justify-self-start sm:justify-self-end">
                  <CheckCircle2 aria-hidden /> {tr('Разрешено')}
                </Badge>
              ) : (
                <Badge tone="danger" className="justify-self-start sm:justify-self-end">
                  <ShieldX aria-hidden /> {tr('Заблокировано')}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <Button variant="secondary" className="justify-self-center" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {tr('Показать ещё')}
        </Button>
      )}
    </div>
  );
}
