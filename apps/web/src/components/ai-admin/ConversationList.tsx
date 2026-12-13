import { Clock, FileEdit, Hand, Inbox, Lock } from 'lucide-react';
import { EmptyState, ListSkeleton } from '@/components/ui/data';
import { SearchInput } from '@/components/ui/form';
import { Avatar, Badge } from '@/components/ui/surface';
import { displayName, type ConversationRow, type InboxFilter, MODE_LABEL } from '@/lib/ai-admin';
import { date, time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { isToday, parseISO } from 'date-fns';
import { tr } from '@/lib/i18n';

export const FILTERS: { value: InboxFilter; label: string }[] = [
  { value: 'all', label: tr('Все') },
  { value: 'unread', label: tr('Непрочитанные') },
  { value: 'needs_human', label: tr('Нужен человек') },
  { value: 'drafts', label: tr('Черновики') },
  { value: 'archived', label: tr('Архив') },
];

const stamp = (iso: string | null) => (!iso ? '' : isToday(parseISO(iso)) ? time(iso) : date(iso, 'd MMM'));

export function ConversationList({
  rows,
  loading,
  error,
  activeId,
  filter,
  onFilter,
  search,
  onSearch,
  onOpen,
}: {
  rows: ConversationRow[] | undefined;
  loading: boolean;
  error?: string | null;
  activeId?: string;
  filter: InboxFilter;
  onFilter: (f: InboxFilter) => void;
  search: string;
  onSearch: (s: string) => void;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid gap-2 border-b border-line p-3">
        <SearchInput value={search} onChange={(e) => onSearch(e.target.value)} placeholder={tr('Имя или телефон')} aria-label={tr('Поиск по переписке')} />
        <div role="group" aria-label={tr('Фильтр переписок')} className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => onFilter(f.value)}
              className={cn(
                'h-8 shrink-0 rounded-full px-3 text-[13px] font-semibold transition-colors',
                filter === f.value ? 'bg-primary text-primary-fg' : 'bg-surface-2 text-fg-muted hover:text-fg',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" aria-label={tr('Список переписок')}>
        {error ? (
          <p role="alert" className="p-4 text-sm text-danger">
            {error}
          </p>
        ) : loading ? (
          <ListSkeleton rows={6} className="p-3" />
        ) : !rows?.length ? (
          <EmptyState
            compact
            icon={<Inbox />}
            title={search || filter !== 'all' ? tr('Ничего не найдено') : tr('Переписок пока нет')}
            description={
              search || filter !== 'all'
                ? tr('Измените фильтр или поиск.')
                : tr('Когда клиент напишет в WhatsApp, диалог появится здесь. Сначала подключите WhatsApp в «Интеграции».')
            }
          />
        ) : (
          <ul>
            {rows.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  aria-current={activeId === c.id ? 'true' : undefined}
                  className={cn(
                    'flex w-full gap-3 border-b border-line px-3 py-3 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none',
                    activeId === c.id && 'bg-primary-soft/60',
                  )}
                >
                  <Avatar name={displayName(c)} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn('truncate text-sm', c.unreadCount ? 'font-bold text-fg' : 'font-semibold text-fg')}>{displayName(c)}</span>
                      <span className="shrink-0 text-xs text-fg-subtle">{stamp(c.lastMessageAt)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-2">
                      <span className={cn('min-w-0 flex-1 truncate text-[13px]', c.unreadCount ? 'text-fg' : 'text-fg-subtle')}>
                        {c.lastMessagePreview ?? tr('Нет сообщений')}
                      </span>
                      {c.unreadCount > 0 && (
                        <span
                          className="tabular grid h-5 min-w-5 place-items-center rounded-full bg-brand-500 px-1.5 text-[11px] font-bold text-white"
                          aria-label={tr('Непрочитанных: {0}', c.unreadCount)}
                        >
                          {c.unreadCount}
                        </span>
                      )}
                    </span>
                    <span className="mt-1.5 flex flex-wrap gap-1">
                      {c.needsHuman && (
                        <Badge tone="danger" size="sm">
                          <Hand />
                          {tr('Нужен человек')}
                        </Badge>
                      )}
                      {c.drafts > 0 && (
                        <Badge tone="warning" size="sm">
                          <FileEdit />
                          {tr('Черновик')}
                          {c.drafts > 1 ? ` ×${c.drafts}` : ''}
                        </Badge>
                      )}
                      <Badge tone={c.mode === 'auto' ? 'brand' : 'neutral'} size="sm">
                        {MODE_LABEL[c.mode]}
                      </Badge>
                      {c.windowOpen ? (
                        <Badge tone="success" size="sm">
                          <Clock />
                          {tr('Окно 24 ч')}
                        </Badge>
                      ) : (
                        <Badge tone="outline" size="sm">
                          <Lock />
                          {tr('Окно закрыто')}
                        </Badge>
                      )}
                      {c.recentFailures > 0 && (
                        <Badge tone="danger" size="sm">
                          {tr('Ошибка отправки')}
                        </Badge>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
