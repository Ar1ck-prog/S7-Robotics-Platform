import { useQueryClient } from '@tanstack/react-query';
import { Baby, BookOpenText, Loader2 } from 'lucide-react';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { AiMonthDigest } from '@/components/parent/AiMonthDigest';
import { ChildHeader, ChildSwitcher } from '@/components/parent/ChildHeader';
import { LessonCard } from '@/components/parent/LessonCard';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/data';
import { Card, Skeleton } from '@/components/ui/surface';
import { useUser } from '@/lib/auth';
import { useActiveChild, useFeed, useFeedLesson } from '@/lib/parent';
import { useRealtimeEvent } from '@/lib/realtime';
import { tr } from '@/lib/i18n';

/** Parent home (spec 5.3): the child first, then the feed of lessons with the mentor's feedback. */
export default function ChildPage() {
  const user = useUser();
  const { query, children, child, select } = useActiveChild();
  const [params] = useSearchParams();
  const lessonId = params.get('lesson');
  const qc = useQueryClient();

  // a new report arrived → refresh the feed and the badges
  useRealtimeEvent('notification', () => void qc.invalidateQueries({ queryKey: ['parent'] }));

  if (query.isLoading) return <PageSkeleton />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!child)
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="mb-4 text-2xl font-extrabold tracking-tight">
          {tr('Здравствуйте,')} {user.fullName.split(' ')[0]}!
        </h1>
        <Card>
          <EmptyState
            icon={<Baby />}
            title={tr('Здесь появится ваш ребёнок')}
            description={tr(
              'Администратор центра добавит ребёнка после записи в группу — обычно в течение рабочего дня. После этого здесь будут расписание, отчёты ментора и фото с занятий.',
            )}
          />
        </Card>
      </div>
    );

  return (
    <div className="mx-auto max-w-2xl">
      <ChildSwitcher items={children} activeId={child.id} onSelect={select} />
      <div className="animate-rise">
        <ChildHeader child={child} />
      </div>
      <AiMonthDigest key={child.id} childId={child.id} childName={child.fullName} />
      <h2 className="mb-3 mt-8 text-lg font-bold">{tr('Лента занятий')}</h2>
      <Feed key={child.id} childId={child.id} childName={child.fullName} lessonId={lessonId} />
    </div>
  );
}

export function Feed({ childId, childName, lessonId }: { childId: string; childName: string; lessonId: string | null }) {
  const feed = useFeed(childId);
  const items = React.useMemo(() => feed.data?.pages.flatMap((p) => p.items) ?? [], [feed.data]);
  const inFeed = !!lessonId && items.some((l) => l.id === lessonId);
  // the linked lesson may be older than the first page — load it separately and pin it on top
  const linked = useFeedLesson(childId, lessonId);
  const qc = useQueryClient();
  React.useEffect(() => {
    if (linked.data) void qc.invalidateQueries({ queryKey: ['parent', 'children'] });
  }, [linked.data, qc]);

  const more = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = more.current;
    if (!el || !feed.hasNextPage) return;
    const obs = new IntersectionObserver((e) => e[0].isIntersecting && !feed.isFetchingNextPage && void feed.fetchNextPage(), { rootMargin: '400px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [feed, feed.hasNextPage, feed.isFetchingNextPage]);

  if (feed.isLoading)
    return (
      <div className="grid gap-3">
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-44 rounded-2xl" />
      </div>
    );
  if (feed.isError) return <ErrorState error={feed.error} onRetry={() => feed.refetch()} />;
  if (!items.length)
    return (
      <Card>
        <EmptyState
          compact
          icon={<BookOpenText />}
          title={tr('Занятий пока не было')}
          description={tr('После первого урока здесь появятся тема, что прошли, отзыв ментора и фото.')}
        />
      </Card>
    );

  return (
    <div className="grid gap-3">
      {linked.data && !inFeed && <LessonCard l={linked.data} childName={childName} highlight />}
      {items.map((l) => (
        <LessonCard key={l.id} l={l} childName={childName} highlight={l.id === lessonId} />
      ))}
      <div ref={more} className="flex justify-center py-2">
        {feed.isFetchingNextPage ? (
          <Loader2 className="size-5 animate-spin text-fg-subtle" />
        ) : feed.hasNextPage ? (
          <Button variant="ghost" onClick={() => void feed.fetchNextPage()}>
            {tr('Показать ещё')}
          </Button>
        ) : (
          <span className="text-[13px] text-fg-subtle">{tr('Это все занятия')}</span>
        )}
      </div>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="mx-auto grid max-w-2xl gap-4" aria-busy>
      <Skeleton className="h-60 rounded-2xl" />
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-56 rounded-2xl" />
    </div>
  );
}
