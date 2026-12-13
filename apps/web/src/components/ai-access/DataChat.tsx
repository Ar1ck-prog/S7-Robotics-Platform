import { Bot, Eraser, Send, TriangleAlert } from 'lucide-react';
import * as React from 'react';
import { AiMarkdown } from '@/components/ai/AiMarkdown';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import { aiErrText, type DataChatResult, type Turn } from '@/lib/ai-access';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * A read-only AI chat. The conversation lives in component state only (nothing in localStorage);
 * `send` gets the history (last turn = the new question) and returns the structured result.
 * `resetKey` clears the conversation when it changes (e.g. another profile or subject in the test chat).
 */
export function DataChat({
  send,
  onResult,
  resetKey,
  placeholder,
  suggestions,
  emptyText,
  disabled,
  label,
  className,
}: {
  send: (messages: Turn[]) => Promise<DataChatResult>;
  onResult?: (r: DataChatResult | null) => void;
  resetKey?: string;
  placeholder?: string;
  suggestions?: string[];
  emptyText?: string;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [input, setInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const end = React.useRef<HTMLDivElement>(null);
  const gen = React.useRef(0);

  React.useEffect(() => {
    gen.current++; // an answer to the previous context must not land in the new one
    setTurns([]);
    setError(null);
    setBusy(false);
    onResult?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);
  React.useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns.length, busy, error]);

  const ask = async (text: string, history: Turn[]) => {
    const q = text.trim();
    if (!q || busy || disabled) return;
    const next: Turn[] = [...history, { role: 'user', content: q }];
    setTurns(next);
    setInput('');
    setError(null);
    setBusy(true);
    onResult?.(null);
    const g = gen.current;
    try {
      const r = await send(next);
      if (g !== gen.current) return;
      setTurns((t) => [...t, { role: 'assistant', content: r.text }]);
      onResult?.(r);
    } catch (e) {
      if (g === gen.current) setError(aiErrText(e));
    } finally {
      if (g === gen.current) setBusy(false);
    }
  };
  const retry = () => {
    const idx = turns.map((t) => t.role).lastIndexOf('user');
    if (idx >= 0) void ask(turns[idx].content, turns.slice(0, idx));
  };

  return (
    <div className={cn('flex min-h-[26rem] flex-col rounded-2xl border border-line bg-surface shadow-card', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 className="font-bold">{label}</h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || (!turns.length && !error)}
          onClick={() => {
            gen.current++;
            setTurns([]);
            setError(null);
            onResult?.(null);
          }}
        >
          <Eraser />
          {tr('Новый разговор')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3" role="log" aria-label={label} aria-live="polite">
        {!turns.length && !busy && (
          <div className="grid gap-3 py-6 text-center">
            <p className="text-sm text-fg-subtle">{emptyText}</p>
            {!!suggestions?.length && (
              <div className="grid gap-2 text-left sm:grid-cols-2">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={disabled}
                    onClick={() => void ask(s, [])}
                    className="min-h-11 rounded-xl border border-line px-3 py-2 text-sm font-medium text-fg transition-colors hover:border-brand-300 hover:bg-surface-2 disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {turns.map((t, i) =>
          t.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-[14px] text-primary-fg">
                {t.content}
              </p>
            </div>
          ) : (
            <div key={i} className="max-w-[92%] rounded-2xl rounded-tl-md border border-line bg-surface px-3.5 py-2.5">
              <AiMarkdown text={t.content} />
            </div>
          ),
        )}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-fg-subtle" role="status">
            <Bot className="size-4 animate-pulse" aria-hidden />
            {tr('ИИ смотрит данные…')}
          </p>
        )}
        {error && (
          <div role="alert" className="flex flex-wrap items-start gap-2 rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-danger">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">{error}</span>
            <Button size="sm" variant="secondary" onClick={retry}>
              {tr('Повторить')}
            </Button>
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input, turns);
        }}
      >
        <div className="flex items-end gap-2">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(input, turns);
              }
            }}
            rows={2}
            maxLength={2000}
            disabled={disabled}
            aria-label={tr('Вопрос ИИ')}
            placeholder={placeholder ?? tr('Задайте вопрос… (Enter — отправить)')}
            className="min-h-[3.25rem] resize-none"
          />
          <Button type="submit" disabled={!input.trim() || disabled} loading={busy} aria-label={tr('Отправить вопрос')}>
            <Send />
            <span className="hidden sm:inline">{tr('Спросить')}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
