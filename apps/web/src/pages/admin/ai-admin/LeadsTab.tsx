import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Inbox, MessageCircle } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/data';
import { Badge, Card } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { type ConversationRow, KEY } from '@/lib/ai-admin';
import { dateTime, phone } from '@/lib/format';
import { tr } from '@/lib/i18n';

interface Lead {
  id: string;
  name: string;
  phone: string;
  childName: string | null;
  childAge: number | null;
  source: string;
  status: 'new' | 'contacted' | 'trial' | 'contract' | 'rejected';
  comment: string | null;
  courseName: string | null;
  createdAt: string;
}

const STATUS: Record<Lead['status'], { label: string; tone: 'info' | 'brand' | 'warning' | 'success' | 'neutral' }> = {
  new: { label: tr('Новая'), tone: 'info' },
  contacted: { label: tr('Связались'), tone: 'brand' },
  trial: { label: tr('Пробное'), tone: 'warning' },
  contract: { label: tr('Договор'), tone: 'success' },
  rejected: { label: tr('Отказ'), tone: 'neutral' },
};

/** Leads that came from WhatsApp. Full management (statuses, trial lessons, contracts) stays in «Заявки» of the CRM. */
export default function LeadsTab() {
  const leads = useQuery({ queryKey: [KEY, 'leads'], queryFn: () => api<Lead[]>('/leads'), refetchInterval: 30_000 });
  // conversation of each lead (active and archived), to link back to the thread
  const convs = useQuery({
    queryKey: [KEY, 'lead-conversations'],
    queryFn: async () => {
      const [a, b] = await Promise.all([
        api<ConversationRow[]>('/ai-admin/conversations', { query: { filter: 'all' } }),
        api<ConversationRow[]>('/ai-admin/conversations', { query: { filter: 'archived' } }),
      ]);
      return [...a, ...b];
    },
  });
  if (leads.isLoading) return <ListSkeleton rows={5} />;
  if (leads.isError) return <ErrorState error={leads.error} onRetry={() => void leads.refetch()} />;
  const rows = (leads.data ?? []).filter((l) => l.source === 'WhatsApp').sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  const byLead = new Map((convs.data ?? []).filter((c) => c.leadId).map((c) => [c.leadId as string, c.id]));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">
          {tr('Заявки из WhatsApp:')} {rows.length}
          {tr('. Статусы, пробные занятия и договоры ведутся в общем разделе «Заявки».')}
        </p>
        <Button asChild variant="secondary" size="sm">
          <Link to="/admin/leads">
            <ExternalLink />
            {tr('Открыть «Заявки»')}
          </Link>
        </Button>
      </div>
      {!rows.length ? (
        <Card className="p-4 sm:p-5">
          <EmptyState
            icon={<Inbox />}
            title={tr('Заявок из WhatsApp пока нет')}
            description={tr(
              'ИИ собирает данные клиента и предлагает заявку, когда включена настройка «Предлагать заявки». Заявку создаёт администратор: подтвердите предложение в переписке или создайте её вручную.',
            )}
            action={
              <Button asChild variant="soft">
                <Link to="/admin/ai-admin/conversations">{tr('К перепискам')}</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((l) => {
            const cid = byLead.get(l.id);
            return (
              <li key={l.id}>
                <Card className="p-4 sm:p-5 grid h-full gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold">{l.name}</p>
                      <p className="text-sm text-fg-subtle">{phone(l.phone)}</p>
                    </div>
                    <Badge tone={STATUS[l.status]?.tone ?? 'neutral'}>{STATUS[l.status]?.label ?? l.status}</Badge>
                  </div>
                  {(l.childName || l.childAge) && (
                    <p className="text-sm">
                      {tr('Ребёнок:')} {l.childName ?? tr('без имени')}
                      {l.childAge ? tr(', {0} лет', l.childAge) : ''}
                      {l.courseName ? ` · ${l.courseName}` : ''}
                    </p>
                  )}
                  {l.comment && <p className="line-clamp-3 text-sm text-fg-muted">{l.comment}</p>}
                  <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-fg-subtle">{dateTime(l.createdAt)}</span>
                    <div className="flex gap-1">
                      {cid && (
                        <Button asChild size="sm" variant="soft">
                          <Link to={`/admin/ai-admin/conversations/${cid}`}>
                            <MessageCircle />
                            {tr('Переписка')}
                          </Link>
                        </Button>
                      )}
                      <Button asChild size="sm" variant="ghost">
                        <Link to="/admin/leads">{tr('В CRM')}</Link>
                      </Button>
                    </div>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
