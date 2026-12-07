import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, Copy, KeyRound, Link2, MessageCircle, ShieldCheck } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { inviteMessage, waLink } from '@/components/shared/InviteLinks';
import { Button } from '@/components/ui/button';
import { EmptyState, Segmented } from '@/components/ui/data';
import { SearchInput } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Progress, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { date, phone as fmtPhone } from '@/lib/format';
import { tr } from '@/lib/i18n';

interface ParentRow {
  id: string;
  fullName: string;
  phone: string;
  status: 'invited' | 'active' | 'blocked';
  lastLoginAt: string | null;
  invitedAt: string | null;
  linkActive: boolean;
  children: string[];
}
interface IssuedLink {
  id: string;
  fullName: string;
  phone: string;
  children: string[];
  url: string;
  expiresAt: string;
}

const SENT_KEY = 's7.parentInvitesSent';
const readSent = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}');
  } catch {
    return {};
  }
};

type Filter = 'todo' | 'all' | 'active';

/**
 * «Доступ родителям»: after the families are imported the admin hands out accounts here. No passwords are generated —
 * each parent gets a one-time link, sets their own password and accepts the data-processing consent. One tap opens
 * WhatsApp with the message ready; the list remembers on this device who was already sent a link.
 */
export function ParentAccessDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['parent-access'], queryFn: () => api<ParentRow[]>('/users/parent-access'), enabled: open });
  const [links, setLinks] = React.useState<Record<string, IssuedLink>>({});
  const [sent, setSent] = React.useState<Record<string, string>>(readSent);
  const [filter, setFilter] = React.useState<Filter>('todo');
  const [search, setSearch] = React.useState('');

  const issue = useMutation({
    mutationFn: (body: { ids?: string[]; onlyWithoutLink?: boolean }) => api<IssuedLink[]>('/users/parent-invites', { method: 'POST', body }),
    onSuccess: (rows) => {
      setLinks((prev) => ({ ...prev, ...Object.fromEntries(rows.map((r) => [r.id, r])) }));
      qc.invalidateQueries({ queryKey: ['parent-access'] });
      if (rows.length > 1) toast.success(tr('Ссылок создано: {0}. Отправьте каждую кнопкой WhatsApp.', rows.length));
      if (!rows.length) toast.info(tr('Новых ссылок не нужно: у всех есть действующая или они уже вошли.'));
    },
  });
  const markSent = (id: string) => {
    const next = { ...readSent(), [id]: new Date().toISOString() };
    localStorage.setItem(SENT_KEY, JSON.stringify(next));
    setSent(next);
  };

  const rows = q.data ?? [];
  const active = rows.filter((r) => r.status === 'active').length;
  const waiting = rows.filter((r) => r.status === 'invited');
  const withoutLink = waiting.filter((r) => !r.linkActive && !links[r.id]).length;
  const term = search.trim().toLowerCase();
  const shown = rows
    .filter((r) => (filter === 'todo' ? r.status === 'invited' : filter === 'active' ? r.status === 'active' : true))
    .filter((r) => !term || [r.fullName, r.phone, ...r.children].some((s) => s.toLowerCase().includes(term)));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="xl"
        title={tr('Доступ родителям')}
        description={tr(
          'Каждый родитель получает личную одноразовую ссылку, сам задаёт пароль и даёт согласие на обработку данных. Логин — его номер телефона.',
        )}
        footer={
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {tr('Готово')}
          </Button>
        }
      >
        {q.isLoading ? (
          <div className="grid gap-2">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-14 rounded-xl" />
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="grid gap-3 rounded-2xl border border-line bg-surface-2/50 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div>
                <div className="flex items-baseline justify-between gap-3 text-sm font-semibold">
                  <span>{tr('Вошли в кабинет')}</span>
                  <span className="tabular text-fg-muted">
                    {active} {tr('из')} {rows.length}
                  </span>
                </div>
                <Progress
                  className="mt-2"
                  value={rows.length ? (active / rows.length) * 100 : 0}
                  tone={active === rows.length && rows.length ? 'success' : 'brand'}
                />
                <p className="mt-2 text-[13px] text-fg-subtle">
                  {withoutLink
                    ? tr('Без ссылки: {0}. Создайте ссылки, затем нажимайте «WhatsApp» у каждого — сообщение уже написано.', withoutLink)
                    : waiting.length
                      ? tr('У всех, кто не вошёл, есть ссылка. Если срок истёк, создайте новую в строке.')
                      : tr('Все родители уже вошли.')}
                </p>
              </div>
              <Button loading={issue.isPending && !issue.variables?.ids} disabled={!withoutLink} onClick={() => issue.mutate({ onlyWithoutLink: true })}>
                <Link2 /> {tr('Создать ссылки ({0})', withoutLink)}
              </Button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Segmented<Filter>
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'todo', label: tr('Не вошли · {0}', waiting.length) },
                  { value: 'active', label: tr('Вошли · {0}', active) },
                  { value: 'all', label: tr('Все') },
                ]}
              />
              <SearchInput className="sm:ml-auto sm:w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Ребёнок или телефон')} />
            </div>

            <ul className="grid gap-2">
              {shown.map((r) => (
                <ParentLine
                  key={r.id}
                  row={r}
                  link={links[r.id]}
                  sentAt={sent[r.id]}
                  issuing={issue.isPending && !!issue.variables?.ids?.includes(r.id)}
                  onIssue={() => issue.mutate({ ids: [r.id] })}
                  onSent={() => markSent(r.id)}
                  onNavigate={() => onOpenChange(false)}
                />
              ))}
            </ul>
            {!shown.length && (
              <EmptyState compact icon={<ShieldCheck />} title={filter === 'todo' && !term ? tr('Все родители уже вошли') : tr('Никого не нашли')} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ParentLine({
  row,
  link,
  sentAt,
  issuing,
  onIssue,
  onSent,
  onNavigate,
}: {
  row: ParentRow;
  link?: IssuedLink;
  sentAt?: string;
  issuing: boolean;
  onIssue: () => void;
  onSent: () => void;
  onNavigate: () => void;
}) {
  const [copied, setCopied] = React.useState(false);
  const item = link ? { fullName: row.fullName, phone: row.phone, url: link.url, expiresAt: link.expiresAt, children: row.children } : null;
  const copy = async () => {
    if (!item) return;
    await navigator.clipboard.writeText(inviteMessage(item));
    setCopied(true);
    onSent();
    toast.success(tr('Сообщение со ссылкой скопировано'));
    setTimeout(() => setCopied(false), 1800);
  };
  const title = row.children.length ? row.children.join(', ') : row.fullName;

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line px-3.5 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <Link to={`/admin/families/${row.id}`} onClick={onNavigate} className="block truncate font-semibold hover:text-primary">
          {title}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-fg-subtle">
          <span className="tabular">{fmtPhone(row.phone)}</span>
          {row.status === 'active' ? (
            <Badge size="sm" tone="success">
              <CheckCircle2 className="size-3" /> {row.lastLoginAt ? tr('вошёл {0}', date(row.lastLoginAt, 'd MMM')) : tr('вошёл')}
            </Badge>
          ) : row.status === 'blocked' ? (
            <Badge size="sm">{tr('заблокирован')}</Badge>
          ) : sentAt ? (
            <Badge size="sm" tone="warning">
              {tr('отправлено {0}', date(sentAt, 'd MMM, HH:mm'))}
            </Badge>
          ) : row.linkActive || link ? (
            <Badge size="sm" tone="warning">
              {tr('ссылка создана')}
            </Badge>
          ) : row.invitedAt ? (
            <Badge size="sm">{tr('ссылка истекла')}</Badge>
          ) : (
            <Badge size="sm">{tr('нет ссылки')}</Badge>
          )}
        </div>
      </div>
      {row.status === 'invited' && (
        <div className="flex flex-wrap gap-2">
          {item ? (
            <>
              <Button size="sm" asChild>
                <a href={waLink(item)} target="_blank" rel="noreferrer noopener" onClick={onSent}>
                  <MessageCircle /> WhatsApp
                </a>
              </Button>
              <Button size="sm" variant="secondary" onClick={copy} aria-label={tr('Скопировать сообщение для {0}', title)}>
                {copied ? <Check /> : <Copy />} {copied ? tr('Скопировано') : tr('Текст')}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              loading={issuing}
              onClick={onIssue}
              title={row.linkActive ? tr('Старая ссылка перестанет работать') : undefined}
            >
              <KeyRound /> {row.linkActive ? tr('Новая ссылка') : tr('Создать ссылку')}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
