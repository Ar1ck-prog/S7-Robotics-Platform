import { Check, Copy, MessageCircle } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { date } from '@/lib/format';
import { tr } from '@/lib/i18n';

export interface InviteItem {
  fullName: string;
  url: string;
  phone?: string;
  expiresAt?: string;
  purpose?: 'invite' | 'reset';
  /** parent links: the children the cabinet is for (named in the message) */
  children?: string[];
}

/** Message for WhatsApp. Imported parents are called «Родитель · <child>»: they get a plain greeting, not «Здравствуйте, Родитель». */
export function inviteMessage(item: InviteItem) {
  // stored name, not a UI string: compare with the raw prefix the import writes
  const first = /^Родитель\s·/.test(item.fullName) ? '' : item.fullName.split(' ')[0];
  const hello = first ? tr('Здравствуйте, {0}!', first) : tr('Здравствуйте!');
  const until = item.expiresAt ? tr('Ссылка одноразовая, действует до {0}.', date(item.expiresAt, 'd MMMM, HH:mm')) : tr('Ссылка одноразовая.');
  if (item.purpose === 'reset') return `${hello} ${tr('Ссылка для нового пароля на платформе S7 Robotics: {0}', item.url)}\n${until}`;
  if (item.children?.length)
    return [
      `${hello} ${tr('Это ваш кабинет родителя в S7 Robotics ({0}): расписание, посещаемость, отчёты ментора и оплаты.', item.children.join(', '))}`,
      tr('Задайте свой пароль по ссылке: {0}', item.url),
      tr('Логин — этот номер телефона.') + ' ' + until,
    ].join('\n');
  return `${hello} ${tr('Вас пригласили на платформу S7 Robotics. Задайте пароль по ссылке: {0}', item.url)}\n${until}`;
}

export function waLink(item: InviteItem) {
  const digits = item.phone?.replace(/\D/g, '');
  return `https://wa.me/${digits ?? ''}?text=${encodeURIComponent(inviteMessage(item))}`;
}

export function InviteRow({ item }: { item: InviteItem }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(item.url);
    setCopied(true);
    toast.success(tr('Ссылка скопирована'));
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{item.fullName}</div>
        {item.expiresAt && (
          <div className="text-xs text-fg-subtle">
            {tr('до')} {date(item.expiresAt, 'd MMM, HH:mm')}
          </div>
        )}
      </div>
      <div className="mt-2 truncate rounded-lg bg-surface px-2.5 py-2 font-mono text-xs text-fg-muted ring-1 ring-line">{item.url}</div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={copy}>
          {copied ? <Check /> : <Copy />} {copied ? tr('Скопировано') : tr('Скопировать')}
        </Button>
        <Button size="sm" variant="soft" asChild>
          <a href={waLink(item)} target="_blank" rel="noreferrer noopener">
            <MessageCircle /> {tr('Отправить в WhatsApp')}
          </a>
        </Button>
      </div>
    </div>
  );
}

export function InviteLinksDialog({ items, onClose, title = tr('Ссылки-приглашения') }: { items: InviteItem[]; onClose: () => void; title?: string }) {
  return (
    <Dialog open={items.length > 0} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={title}
        description={tr('Отправьте ссылку человеку — по ней он задаст пароль. Ссылка одноразовая, срок задаётся в настройках.')}
        footer={<Button onClick={onClose}>{tr('Готово')}</Button>}
      >
        <div className="grid gap-3">
          {items.map((i) => (
            <InviteRow key={i.url} item={i} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
