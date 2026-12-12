import { FileText, Lock, Send } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import { date } from '@/lib/format';
import { tr } from '@/lib/i18n';

export function Composer({
  windowOpen,
  windowExpiresAt,
  sending,
  onSend,
  onTemplate,
}: {
  windowOpen: boolean;
  windowExpiresAt: string | null;
  sending: boolean;
  onSend: (text: string) => Promise<unknown>;
  onTemplate: () => void;
}) {
  const [text, setText] = React.useState('');
  const submit = async () => {
    const body = text.trim();
    if (!body || sending) return;
    try {
      await onSend(body);
      setText('');
    } catch {
      /* the error is shown by the caller; keep the draft text */
    }
  };
  return (
    <div className="border-t border-line bg-surface p-3">
      {!windowOpen && (
        <div id="composer-closed" className="mb-2 flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-fg-muted">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            {tr('Окно 24 часа закрыто')}
            {windowExpiresAt ? tr(' (истекло {0})', date(windowExpiresAt, 'd MMM, HH:mm')) : ''}
            {tr('. WhatsApp разрешает писать клиенту первым только одобренным шаблоном. Свободный текст можно будет отправить, когда клиент ответит.')}
          </p>
        </div>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void submit();
            }
          }}
          disabled={!windowOpen}
          aria-label={tr('Сообщение клиенту')}
          aria-describedby={!windowOpen ? 'composer-closed' : undefined}
          placeholder={windowOpen ? tr('Напишите ответ клиенту… (Ctrl+Enter — отправить)') : tr('Отправка текста недоступна: окно 24 часа закрыто')}
          rows={2}
          maxLength={4096}
          className="min-h-[3.25rem] resize-none"
        />
        <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
          <Button variant="secondary" onClick={onTemplate} aria-label={tr('Отправить шаблон WhatsApp')}>
            <FileText />
            <span className="hidden sm:inline">{tr('Шаблон')}</span>
          </Button>
          <Button onClick={() => void submit()} disabled={!windowOpen || !text.trim()} loading={sending} aria-label={tr('Отправить сообщение')}>
            <Send />
            <span className="hidden sm:inline">{tr('Отправить')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
