import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { isSameDay } from 'date-fns';
import {
  Bell,
  BellOff,
  BookOpenCheck,
  CalendarX2,
  CheckCheck,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileSignature,
  Inbox,
  type LucideIcon,
  MessageCircle,
  ScanSearch,
  Send,
  ShieldAlert,
  UserX,
  Wrench,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Segmented } from '@/components/ui/data';
import { Card, Skeleton } from '@/components/ui/surface';
import { api, type Page } from '@/lib/api';
import { ago, relativeDay } from '@/lib/format';
import { cn } from '@/lib/utils';
import * as React from 'react';
import { tr } from '@/lib/i18n';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const ICONS: Record<string, { icon: LucideIcon; cls: string }> = {
  'feedback.sent': { icon: Send, cls: 'bg-primary-soft text-primary-soft-fg' },
  'attendance.absent': { icon: UserX, cls: 'bg-warning-soft text-warning' },
  'chat.message': { icon: MessageCircle, cls: 'bg-primary-soft text-primary-soft-fg' },
  'methodology.released': { icon: BookOpenCheck, cls: 'bg-success-soft text-success' },
  'methodology.suspicious': { icon: ShieldAlert, cls: 'bg-danger-soft text-danger' },
  'task.assigned': { icon: ClipboardList, cls: 'bg-info-soft text-info' },
  'task.due': { icon: ClipboardList, cls: 'bg-warning-soft text-warning' },
  'task.done': { icon: ClipboardCheck, cls: 'bg-success-soft text-success' },
  'payment.reminder': { icon: CreditCard, cls: 'bg-warning-soft text-warning' },
  'payment.overdue': { icon: CreditCard, cls: 'bg-danger-soft text-danger' },
  'payment.received': { icon: CreditCard, cls: 'bg-success-soft text-success' },
  'invoice.created': { icon: CreditCard, cls: 'bg-info-soft text-info' },
  'lesson.cancelled': { icon: CalendarX2, cls: 'bg-danger-soft text-danger' },
  'lesson.moved': { icon: CalendarX2, cls: 'bg-warning-soft text-warning' },
  'contract.expiring': { icon: FileSignature, cls: 'bg-warning-soft text-warning' },
  'lead.new': { icon: Inbox, cls: 'bg-primary-soft text-primary-soft-fg' },
  'inventory.report': { icon: Wrench, cls: 'bg-warning-soft text-warning' },
  'money_watch.finding': { icon: ScanSearch, cls: 'bg-danger-soft text-danger' },
};

/** Notification center: everything that happened, grouped by day; a tap opens the related screen. */
export default function NotificationsPage() {
  const [filter, setFilter] = React.useState<'all' | 'unread'>('all');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useInfiniteQuery({
    queryKey: ['notifications', filter],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Page<Notification> & { unread: number }>('/notifications', { query: { page: pageParam, pageSize: 30, unread: filter === 'unread' || undefined } }),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = list.data?.pages[0]?.unread ?? 0;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['notifications'] });
    void qc.invalidateQueries({ queryKey: ['counters'] });
  };
  const readAll = async () => {
    await api('/notifications/read-all', { method: 'POST', body: {} });
    refresh();
  };
  const open = async (n: Notification) => {
    if (!n.readAt) {
      await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
      refresh();
    }
    if (n.link) navigate(n.link);
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={tr('Уведомления')}
        description={unread ? tr('Непрочитанных: {0}', unread) : tr('Всё прочитано')}
        actions={
          <>
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: tr('Все') },
                { value: 'unread', label: tr('Новые') },
              ]}
            />
            {unread > 0 && (
              <Button variant="secondary" size="sm" onClick={() => void readAll()}>
                <CheckCheck /> {tr('Прочитать все')}
              </Button>
            )}
          </>
        }
      />
      {list.isLoading ? (
        <Card className="grid gap-1 p-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </Card>
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !items.length ? (
        <Card>
          <EmptyState
            icon={filter === 'unread' ? <BellOff /> : <Bell />}
            title={filter === 'unread' ? tr('Новых уведомлений нет') : tr('Уведомлений пока нет')}
            description={tr('Здесь появятся отчёты об уроках, сообщения, напоминания и задачи.')}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul>
            {items.map((n, i) => {
              const prev = items[i - 1];
              const newDay = !prev || !isSameDay(new Date(prev.createdAt), new Date(n.createdAt));
              const meta = ICONS[n.type] ?? { icon: Bell, cls: 'bg-surface-2 text-fg-muted' };
              const Icon = meta.icon;
              return (
                <li key={n.id}>
                  {newDay && (
                    <div className="border-b border-line bg-surface-2/50 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-fg-subtle">
                      {relativeDay(n.createdAt)}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void open(n)}
                    className={cn(
                      'flex w-full items-start gap-3 border-b border-line px-4 py-3.5 text-left transition-colors last:border-0 hover:bg-surface-2',
                      !n.readAt && 'bg-primary-soft/40',
                    )}
                  >
                    <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', meta.cls)}>
                      <Icon className="size-[18px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={cn('text-[15px] leading-snug', n.readAt ? 'font-semibold' : 'font-bold')}>{n.title}</span>
                        <span className="shrink-0 text-[11px] text-fg-subtle">{ago(n.createdAt)}</span>
                      </div>
                      {n.body && <p className="mt-0.5 line-clamp-2 text-[13px] text-fg-muted">{n.body}</p>}
                    </div>
                    {!n.readAt && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label={tr('Не прочитано')} />}
                  </button>
                </li>
              );
            })}
          </ul>
          {list.hasNextPage && (
            <div className="border-t border-line p-2 text-center">
              <Button variant="ghost" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                {tr('Показать ещё')}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
