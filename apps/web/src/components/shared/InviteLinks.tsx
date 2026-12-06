import { Check, Copy, MessageCircle } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { date } from '@/lib/format';

export interface InviteItem {
  fullName: string;
  url: string;
  phone?: string;
  expiresAt?: string;
  purpose?: 'invite' | 'reset';
}

function waLink(item: InviteItem) {
  const text =
    item.purpose === 'reset'
      ? `Здравствуйте, ${item.fullName.split(' ')[0]}! Ссылка для нового пароля на платформе S7 Robotics: ${item.url}`
      : `Здравствуйте, ${item.fullName.split(' ')[0]}! Вас пригласили на платформу S7 Robotics. Задайте пароль по ссылке: ${item.url}\nСсылка действует 72 часа.`;
  const digits = item.phone?.replace(/\D/g, '');
  return `https://wa.me/${digits ?? ''}?text=${encodeURIComponent(text)}`;
}

export function InviteRow({ item }: { item: InviteItem }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(item.url);
    setCopied(true);
    toast.success('Ссылка скопирована');
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{item.fullName}</div>
        {item.expiresAt && <div className="text-xs text-fg-subtle">до {date(item.expiresAt, 'd MMM, HH:mm')}</div>}
      </div>
      <div className="mt-2 truncate rounded-lg bg-surface px-2.5 py-2 font-mono text-xs text-fg-muted ring-1 ring-line">{item.url}</div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={copy}>
          {copied ? <Check /> : <Copy />} {copied ? 'Скопировано' : 'Скопировать'}
        </Button>
        <Button size="sm" variant="soft" asChild>
          <a href={waLink(item)} target="_blank" rel="noreferrer noopener">
            <MessageCircle /> Отправить в WhatsApp
          </a>
        </Button>
      </div>
    </div>
  );
}

export function InviteLinksDialog({ items, onClose, title = 'Ссылки-приглашения' }: { items: InviteItem[]; onClose: () => void; title?: string }) {
  return (
    <Dialog open={items.length > 0} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={title}
        description="Отправьте ссылку человеку — по ней он задаст пароль. Ссылка одноразовая и действует 72 часа."
        footer={<Button onClick={onClose}>Готово</Button>}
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
