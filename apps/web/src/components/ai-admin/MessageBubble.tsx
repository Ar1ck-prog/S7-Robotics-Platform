import { AlertCircle, Ban, Bot, Check, CheckCheck, Clock, RotateCw, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Author, MessageStatus, WaMessage } from '@/lib/ai-admin';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const AUTHOR: Record<Author, string> = { customer: tr('Клиент'), ai: tr('ИИ'), admin: tr('Администратор'), system: tr('Система') };

const STATUS_TEXT: Record<MessageStatus, string> = {
  received: tr('Получено'),
  draft: tr('Черновик'),
  queued: tr('В очереди на отправку'),
  sending: tr('Отправляется'),
  accepted: tr('Принято WhatsApp'),
  sent: tr('Отправлено'),
  delivered: tr('Доставлено'),
  read: tr('Прочитано'),
  failed: tr('Не отправлено'),
  cancelled: tr('Отменено'),
};

export function StatusTicks({ status }: { status: MessageStatus }) {
  const label = STATUS_TEXT[status];
  if (status === 'queued' || status === 'sending') return <Clock className="size-3.5" aria-label={label} role="img" />;
  if (status === 'accepted' || status === 'sent') return <Check className="size-3.5" aria-label={label} role="img" />;
  if (status === 'delivered') return <CheckCheck className="size-3.5" aria-label={label} role="img" />;
  if (status === 'read') return <CheckCheck className="size-3.5 text-info" aria-label={label} role="img" />;
  if (status === 'failed') return <AlertCircle className="size-3.5 text-danger" aria-label={label} role="img" />;
  if (status === 'cancelled') return <Ban className="size-3.5" aria-label={label} role="img" />;
  return null;
}

/** Media bytes are never stored: only a chip with the type. */
export function mediaChip(m: WaMessage) {
  if (m.type === 'template') return m.template ? tr('Шаблон «{0}»', m.template.name) : tr('Шаблон');
  if (m.type === 'text') return null;
  const mime = typeof m.media?.mime_type === 'string' ? (m.media.mime_type as string) : m.type;
  return `📎 ${mime}`;
}

const metaList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Quiet line for the reviewer: which knowledge items the AI used and why it handed over. Never sent to the customer. */
export function AiMetaLine({ meta }: { meta: WaMessage['aiMeta'] }) {
  if (!meta) return null;
  const facts = metaList(meta.usedFacts);
  const blocked = metaList(meta.blocked);
  const parts = [
    facts.length ? tr('Факты: {0}', facts.join(', ')) : null,
    typeof meta.handoffReason === 'string' && meta.handoffReason ? tr('Передача человеку: {0}', meta.handoffReason) : null,
    blocked.length ? tr('Защита: {0}', blocked.join(', ')) : null,
    meta.edited ? tr('Отредактировано') : null,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <p className="mt-1 text-[11px] leading-snug text-fg-subtle">{parts.join(' · ')}</p>;
}

export function MessageBubble({ m, onRetry, retrying }: { m: WaMessage; onRetry?: (id: string) => void; retrying?: boolean }) {
  const mine = m.direction === 'out';
  const chip = mediaChip(m);
  const failed = m.status === 'failed';
  const cancelled = m.status === 'cancelled';
  const AuthorIcon = m.author === 'ai' ? Bot : UserRound;
  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <div className={cn('max-w-[85%] sm:max-w-[70%]', mine && 'text-right')}>
        {mine && (
          <p className="mb-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-fg-subtle">
            <AuthorIcon className="size-3" aria-hidden />
            {AUTHOR[m.author]}
          </p>
        )}
        <div
          className={cn(
            'rounded-2xl px-3.5 py-2 text-left text-[14px] leading-relaxed',
            mine ? (m.author === 'ai' ? 'bg-primary-soft text-primary-soft-fg' : 'bg-primary text-primary-fg') : 'border border-line bg-surface text-fg',
            failed && 'ring-2 ring-danger/40',
            cancelled && 'opacity-60',
          )}
        >
          {chip && <span className="mb-1 inline-block rounded-md bg-black/10 px-1.5 py-0.5 text-xs font-semibold dark:bg-white/10">{chip}</span>}
          {m.body ? (
            <p className={cn('whitespace-pre-wrap break-words', cancelled && 'line-through')}>{m.body}</p>
          ) : !chip ? (
            <p className="italic opacity-70">{tr('Сообщение без текста')}</p>
          ) : null}
        </div>
        <div className={cn('mt-1 flex items-center gap-1.5 text-[11px] text-fg-subtle', mine && 'justify-end')}>
          <span>{time(m.sentAt ?? m.createdAt)}</span>
          {mine && <StatusTicks status={m.status} />}
          {cancelled && <span>{tr('Отменено')}</span>}
        </div>
        {failed && (
          <div className="mt-1 flex flex-wrap items-center justify-end gap-2" role="alert">
            <span className="text-xs font-medium text-danger">{m.errorMessage ?? tr('Не удалось отправить')}</span>
            {onRetry && m.errorCode !== 'window_closed' && (
              <Button size="sm" variant="secondary" loading={retrying} onClick={() => onRetry(m.id)}>
                <RotateCw />
                {tr('Повторить')}
              </Button>
            )}
          </div>
        )}
        {m.author === 'ai' && <AiMetaLine meta={m.aiMeta} />}
      </div>
    </div>
  );
}
