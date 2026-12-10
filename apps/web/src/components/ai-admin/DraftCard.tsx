import { Bot, Check, Pencil, X } from 'lucide-react';
import * as React from 'react';
import { AiMetaLine } from '@/components/ai-admin/MessageBubble';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import type { WaMessage } from '@/lib/ai-admin';
import { time } from '@/lib/format';
import { tr } from '@/lib/i18n';

/** AI draft awaiting an administrator: approve, edit then approve, or reject. */
export function DraftCard({
  m,
  windowOpen,
  busy,
  onApprove,
  onReject,
}: {
  m: WaMessage;
  windowOpen: boolean;
  busy: boolean;
  onApprove: (id: string, body?: string) => void;
  onReject: (id: string) => void;
}) {
  const [editing, setEditing] = React.useState(false);
  const [text, setText] = React.useState(m.body ?? '');
  const tooLong = text.length > 4096;
  return (
    <div className="flex justify-end">
      <section
        aria-label={tr('Черновик ИИ')}
        className="w-full max-w-[92%] rounded-2xl border-2 border-dashed border-brand-500/50 bg-primary-soft/40 p-3 sm:max-w-[75%]"
      >
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-primary-soft-fg">
          <Bot className="size-3.5" aria-hidden />
          {tr('Черновик ИИ · ждёт вашего решения')}
          <span className="ml-auto font-normal text-fg-subtle">{time(m.createdAt)}</span>
        </p>
        {editing ? (
          <div className="grid gap-2">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              aria-label={tr('Текст ответа')}
              maxLength={4200}
              aria-invalid={tooLong || undefined}
            />
            <p className={`text-xs ${tooLong ? 'text-danger' : 'text-fg-subtle'}`}>{text.length} / 4096</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={busy} disabled={!text.trim() || tooLong || !windowOpen} onClick={() => onApprove(m.id, text.trim())}>
                <Check />
                {tr('Отправить правку')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setText(m.body ?? '');
                }}
              >
                {tr('Отмена')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-fg">{m.body}</p>
            <AiMetaLine meta={m.aiMeta} />
            {!windowOpen && (
              <p className="mt-2 text-xs font-medium text-warning">
                {tr('Окно 24 часа закрыто: черновик нельзя отправить. Отклоните его или отправьте шаблон.')}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" loading={busy} disabled={!windowOpen} onClick={() => onApprove(m.id)}>
                <Check />
                {tr('Одобрить и отправить')}
              </Button>
              <Button size="sm" variant="secondary" disabled={busy || !windowOpen} onClick={() => setEditing(true)}>
                <Pencil />
                {tr('Изменить')}
              </Button>
              <Button size="sm" variant="danger-soft" disabled={busy} onClick={() => onReject(m.id)}>
                <X />
                {tr('Отклонить')}
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
