import { useQuery } from '@tanstack/react-query';
import { MessagesSquare } from 'lucide-react';
import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ConversationList, FILTERS } from '@/components/ai-admin/ConversationList';
import { ConversationThread } from '@/components/ai-admin/ConversationThread';
import { EmptyState } from '@/components/ui/data';
import { api } from '@/lib/api';
import { type ConversationRow, errText, type InboxFilter, KEY } from '@/lib/ai-admin';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const isFilter = (v: string | null): v is InboxFilter => FILTERS.some((f) => f.value === v);

/** Inbox: list on the left, thread on the right; on a phone they are two screens (/conversations and /conversations/:id). */
export default function ConversationsPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter: InboxFilter = isFilter(params.get('filter')) ? (params.get('filter') as InboxFilter) : 'all';
  const [search, setSearch] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const list = useQuery({
    queryKey: [KEY, 'conversations', filter, debounced],
    queryFn: () => api<ConversationRow[]>('/ai-admin/conversations', { query: { filter, q: debounced || undefined } }),
    refetchInterval: 5000,
    placeholderData: (prev) => prev,
  });

  const open = (cid: string) => nav({ pathname: `/admin/ai-admin/conversations/${cid}`, search: params.toString() ? `?${params}` : '' });
  const back = () => nav({ pathname: '/admin/ai-admin/conversations', search: params.toString() ? `?${params}` : '' });

  return (
    <div className="flex h-[calc(100dvh-14.5rem)] min-h-[440px] overflow-hidden rounded-2xl border border-line bg-surface shadow-card lg:h-[calc(100dvh-13rem)]">
      <aside
        aria-label={tr('Переписки')}
        className={cn('min-h-0 w-full flex-col border-line lg:flex lg:w-[360px] lg:shrink-0 lg:border-r', id ? 'hidden' : 'flex')}
      >
        <ConversationList
          rows={list.data}
          loading={list.isLoading}
          error={list.isError ? errText(list.error, tr('Не удалось загрузить переписки')) : null}
          activeId={id}
          filter={filter}
          onFilter={(f) =>
            setParams(
              (p) => {
                if (f === 'all') p.delete('filter');
                else p.set('filter', f);
                return p;
              },
              { replace: true },
            )
          }
          search={search}
          onSearch={setSearch}
          onOpen={open}
        />
      </aside>
      <section aria-label={tr('Переписка')} className={cn('min-h-0 min-w-0 flex-1 flex-col bg-bg lg:flex', id ? 'flex' : 'hidden')}>
        {id ? (
          <ConversationThread key={id} id={id} onBack={back} onGone={back} />
        ) : (
          <EmptyState
            icon={<MessagesSquare />}
            title={tr('Выберите переписку')}
            description={tr('Слева — диалоги клиентов из WhatsApp. Новые и требующие внимания выше.')}
            className="m-auto"
          />
        )}
      </section>
    </div>
  );
}
