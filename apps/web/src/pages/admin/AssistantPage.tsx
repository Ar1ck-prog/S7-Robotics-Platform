import { ArrowUp, Eraser, Sparkles, TriangleAlert } from 'lucide-react';
import * as React from 'react';
import { Link, useSearchParams } from 'react-router';
import { AiMarkdown } from '@/components/ai/AiMarkdown';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/data';
import { Card } from '@/components/ui/surface';
import { useAi } from '@/lib/ai';
import { api, ApiError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { getLang, tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  tools?: string[];
  /** tool calls the access gate refused (settings or security ceiling) */
  blocked?: { tool: string; reason: string | null }[];
}

const TOOL_LABEL: Record<string, string> = {
  get_students: tr('Ученики'),
  get_groups: tr('Группы'),
  get_schedule: tr('Расписание'),
  get_debts: tr('Долги'),
  get_leads: tr('Заявки'),
  get_finance_summary: tr('Финансы'),
  get_inventory: tr('Инвентарь'),
  get_methodology: tr('Методика'),
  center_snapshot: tr('Сводка центра'),
  find_students: tr('Ученики'),
  groups: tr('Группы'),
  schedule: tr('Расписание'),
  debts: tr('Долги'),
  leads: tr('Заявки'),
  finance_month: tr('Деньги за месяц'),
  methodology_lesson: tr('Методика'),
  inventory: tr('Инвентарь'),
};

const SUGGESTIONS = [
  tr('Кто должен за этот месяц?'),
  tr('Какие группы недобраны и где есть места?'),
  tr('Что у нас завтра по расписанию?'),
  tr('Хватает ли наборов и что в ремонте?'),
  tr('Сколько заработали и потратили в этом месяце?'),
  tr('Какие заявки ждут ответа?'),
  tr('Что проходим на уроке 5?'),
  tr('Как дела в центре в целом?'),
];

/** The conversation lives on this device only (per user); the server keeps nothing but an audit line. */
const storageKey = (userId: string) => `s7.assistant.${userId}`;
const MAX_KEPT = 40;

function loadTurns(userId: string): Turn[] {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(v) ? v.filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string') : [];
  } catch {
    return [];
  }
}

export default function AssistantPage() {
  const ai = useAi();
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const [turns, setTurns] = React.useState<Turn[]>(() => loadTurns(user.id));
  const [input, setInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const endRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    localStorage.setItem(storageKey(user.id), JSON.stringify(turns.slice(-MAX_KEPT)));
  }, [turns, user.id]);
  React.useEffect(() => {
    if (turns.length || busy || error) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, busy, error]);

  const send = React.useCallback(
    async (text: string, history: Turn[]) => {
      const q = text.trim();
      if (!q || busy) return;
      const next = [...history, { role: 'user' as const, content: q }];
      setTurns(next);
      setInput('');
      setError(null);
      setBusy(true);
      try {
        const r = await api<{ text: string; toolsUsed: string[]; blocked?: { tool: string; reason: string | null }[] }>('/ai/assistant', {
          method: 'POST',
          body: { messages: next.slice(-20).map(({ role, content }) => ({ role, content })), lang: getLang() },
        });
        setTurns((t) => [...t, { role: 'assistant', content: r.text, tools: r.toolsUsed, blocked: r.blocked?.length ? r.blocked : undefined }]);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : tr('ИИ сейчас недоступен'));
      } finally {
        setBusy(false);
        inputRef.current?.focus();
      }
    },
    [busy],
  );

  // «Спросить ИИ» from the palette: ask once, then drop the parameter
  const asked = React.useRef(false);
  React.useEffect(() => {
    const q = params.get('q');
    if (!q || asked.current || !ai.enabled) return;
    asked.current = true;
    setParams({}, { replace: true });
    void send(q, turns);
  }, [params, ai.enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = () => {
    const lastUser = [...turns].reverse().find((t) => t.role === 'user');
    if (!lastUser) return;
    const idx = turns.lastIndexOf(lastUser);
    void send(lastUser.content, turns.slice(0, idx));
  };

  if (!ai.enabled)
    return (
      <Card className="mx-auto mt-6 max-w-xl">
        <EmptyState
          icon={<Sparkles />}
          title={tr('ИИ-помощник выключен')}
          description={
            ai.configured
              ? tr('Включите его в настройках центра — и спрашивайте про учеников, долги, расписание и склад обычными словами.')
              : tr('На сервере не задан ключ Claude. Попросите разработчика добавить ANTHROPIC_API_KEY.')
          }
          action={
            ai.configured && (
              <Button asChild variant="secondary">
                <Link to="/admin/settings">{tr('Открыть настройки')}</Link>
              </Button>
            )
          }
        />
      </Card>
    );

  const empty = turns.length === 0 && !busy;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-12rem)] max-w-3xl flex-col">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-violet-500 text-white shadow-brand">
          <Sparkles className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-extrabold tracking-tight text-fg sm:text-2xl">{tr('ИИ-помощник')}</h1>
          <p className="truncate text-sm text-fg-subtle">{tr('Отвечает по живым данным центра. Только читает — ничего не меняет.')}</p>
        </div>
        {turns.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => (setTurns([]), setError(null))} disabled={busy}>
            <Eraser /> <span className="hidden sm:inline">{tr('Новый разговор')}</span>
          </Button>
        )}
      </div>

      <div className="flex-1" aria-live="polite">
        {empty ? (
          <Card className="ai-aurora p-5 sm:p-7">
            <h2 className="text-lg font-bold text-fg">{tr('Спросите обычными словами')}</h2>
            <p className="mt-1 text-sm text-fg-muted">
              {tr('Помощник сам посмотрит учеников, группы, расписание, долги, заявки, деньги, методику и склад — и ответит со ссылками на нужные карточки.')}
            </p>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s, turns)}
                  className="min-h-11 rounded-xl border border-line bg-surface/80 px-3.5 py-2.5 text-left text-sm font-medium text-fg transition-colors hover:border-brand-300 hover:bg-surface"
                >
                  {s}
                </button>
              ))}
            </div>
            <p className="mt-5 text-xs text-fg-subtle">{tr('В ИИ уходят только имена детей и родителей — без фамилий, телефонов и дат рождения.')}</p>
          </Card>
        ) : (
          <ol className="grid gap-4">
            {turns.map((t, i) =>
              t.role === 'user' ? (
                <li key={i} className="flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-[15px] text-primary-fg">
                    {t.content}
                  </div>
                </li>
              ) : (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-1 grid size-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-400 to-violet-500 text-white">
                    <Sparkles className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-line bg-surface px-4 py-3 shadow-xs">
                    <AiMarkdown text={t.content} />
                    {!!t.blocked?.length && (
                      <p role="status" className="mt-3 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs text-fg">
                        <TriangleAlert className="mr-1 inline size-3.5 text-warning" aria-hidden />
                        {tr('Доступ к части данных закрыт настройками «Доступ к данным»:')}{' '}
                        {t.blocked.map((b) => (b.reason ? `${b.tool} (${b.reason})` : b.tool)).join(', ')}
                      </p>
                    )}
                    {!!t.tools?.length && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5 text-xs text-fg-subtle">
                        {tr('Смотрел:')}
                        {[...new Set(t.tools)].map((n) => (
                          <span key={n} className="rounded-full bg-surface-2 px-2 py-0.5 font-medium text-fg-muted">
                            {TOOL_LABEL[n] ?? n}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              ),
            )}
            {busy && (
              <li className="flex items-center gap-2.5" aria-label={tr('ИИ думает')}>
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-400 to-violet-500 text-white">
                  <Sparkles className="size-3.5 animate-pulse" />
                </span>
                <div className="ai-shimmer rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm text-fg-subtle">{tr('Смотрю данные центра…')}</div>
              </li>
            )}
            {error && (
              <li className="flex items-start gap-2.5 rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span className="flex-1">{error}</span>
                <Button size="sm" variant="secondary" onClick={retry}>
                  {tr('Повторить')}
                </Button>
              </li>
            )}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 mt-4 lg:bottom-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input, turns);
        }}
      >
        <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-elevated p-2 shadow-pop focus-within:border-brand-400">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            maxLength={2000}
            onChange={(e) => {
              setInput(e.target.value);
              e.currentTarget.style.height = 'auto';
              e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 160)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(input, turns);
              }
            }}
            placeholder={tr('Задайте вопрос…')}
            aria-label={tr('Вопрос ИИ-помощнику')}
            className="max-h-40 min-h-10 flex-1 resize-none bg-transparent [scrollbar-width:none] px-2 py-2 text-base text-fg outline-none placeholder:text-fg-subtle sm:text-[15px]"
          />
          <Button type="submit" size="icon" aria-label={tr('Отправить')} disabled={!input.trim() || busy} className={cn('shrink-0 rounded-xl')}>
            <ArrowUp />
          </Button>
        </div>
      </form>
    </div>
  );
}
