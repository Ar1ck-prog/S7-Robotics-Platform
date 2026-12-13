import { useMutation } from '@tanstack/react-query';
import { Bot, FlaskConical, MessageSquarePlus, RotateCcw, Send } from 'lucide-react';
import * as React from 'react';
import { Note, usd } from '@/components/ai-admin/parts';
import { AccessCheckChat } from '@/components/ai-access/AccessCheckChat';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/data';
import { NativeSelect, Textarea } from '@/components/ui/form';
import { Badge, Card } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { errText, MODE_LABEL, type Mode } from '@/lib/ai-admin';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

interface Turn {
  role: 'customer' | 'center';
  text: string;
}
interface TestResult {
  reply: string | null;
  language: string;
  handoff: boolean;
  handoffReason: string | null;
  intent: string;
  lead: { parentName: string | null; childName: string | null; childAge: number | null; interest: string | null } | null;
  usedFacts: string[];
  blocked: string[];
  costUsd: number;
  facts: { ref: string; title: string }[];
  outcome: 'draft' | 'would_send' | 'handoff' | 'manual';
  sandbox: true;
}

const OUTCOME: Record<TestResult['outcome'], { label: string; hint: string; tone: 'brand' | 'warning' | 'danger' | 'neutral' }> = {
  draft: { label: tr('Появился бы черновик'), hint: tr('Администратор одобрил бы ответ перед отправкой.'), tone: 'brand' },
  would_send: { label: tr('Ушёл бы клиенту сам'), hint: tr('Автоотправка включена, и переписка в режиме «Авто».'), tone: 'warning' },
  handoff: { label: tr('Передан человеку'), hint: tr('ИИ не стал отвечать и позвал администратора.'), tone: 'danger' },
  manual: { label: tr('Режим «Вручную»'), hint: tr('В этом режиме ИИ ничего не пишет.'), tone: 'neutral' },
};
const INTENT: Record<string, string> = {
  question: tr('Вопрос'),
  enroll: tr('Хочет записаться'),
  smalltalk: 'Small talk',
  complaint: tr('Жалоба'),
  other: tr('Другое'),
};
const MAX_TURNS = 20;

function WhatsAppSandbox() {
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [result, setResult] = React.useState<TestResult | null>(null);
  const [text, setText] = React.useState('');
  const [mode, setMode] = React.useState<Mode>('approval');
  const end = React.useRef<HTMLDivElement>(null);

  const run = useMutation({
    mutationFn: (history: Turn[]) => api<TestResult>('/ai-admin/test-chat', { method: 'POST', body: { messages: history.slice(-MAX_TURNS), mode } }),
    onMutate: () => setResult(null),
    onSuccess: setResult,
  });
  React.useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns.length, result, run.isPending]);

  const ask = () => {
    const t = text.trim();
    if (!t || run.isPending) return;
    const next: Turn[] = [...turns, { role: 'customer', text: t }];
    setTurns(next);
    setText('');
    run.mutate(next);
  };
  const reset = () => {
    setTurns([]);
    setResult(null);
    run.reset();
  };
  const useReply = () => {
    if (!result?.reply) return;
    setTurns((t) => [...t, { role: 'center', text: result.reply as string }]);
    setResult(null);
  };

  const o = result ? OUTCOME[result.outcome] : null;
  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <Note tone="info" className="flex items-start gap-2 font-medium">
        <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          {tr('Песочница: ничего не отправляется клиентам и заявки не создаются.')}
          <span className="block font-normal text-fg-muted">
            {tr(
              'Работают та же база знаний и тот же ИИ, что и в WhatsApp, поэтому запросы расходуют токены DeepSeek. Диалог хранится только на этой странице.',
            )}
          </span>
        </span>
      </Note>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="flex min-h-[28rem] flex-col gap-3 p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h2 className="font-bold">{tr('Тестовый диалог')}</h2>
            <div className="flex items-center gap-2">
              <label htmlFor="sandbox-mode" className="text-sm text-fg-subtle">
                {tr('Режим')}
              </label>
              <NativeSelect id="sandbox-mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="h-9 w-auto sm:h-9">
                {(['approval', 'auto', 'manual'] as Mode[]).map((m) => (
                  <option key={m} value={m}>
                    {MODE_LABEL[m]}
                  </option>
                ))}
              </NativeSelect>
              <Button variant="ghost" size="sm" onClick={reset} disabled={!turns.length && !result}>
                <RotateCcw />
                {tr('Сначала')}
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4" role="log" aria-label={tr('Тестовый диалог')} aria-live="polite">
            {!turns.length && (
              <p className="py-10 text-center text-sm text-fg-subtle">
                {tr('Напишите сообщение от имени клиента, например: «Сколько стоит робототехника для ребёнка 8 лет?»')}
              </p>
            )}
            {turns.map((t, i) => (
              <div key={i} className={cn('flex', t.role === 'center' ? 'justify-end' : 'justify-start')}>
                <div className="max-w-[85%]">
                  <p className={cn('mb-0.5 text-[11px] font-semibold text-fg-subtle', t.role === 'center' && 'text-right')}>
                    {t.role === 'center' ? tr('Центр') : tr('Клиент')}
                  </p>
                  <p
                    className={cn(
                      'whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[14px]',
                      t.role === 'center' ? 'bg-primary text-primary-fg' : 'border border-line bg-surface',
                    )}
                  >
                    {t.text}
                  </p>
                </div>
              </div>
            ))}
            {run.isPending && (
              <p className="flex items-center gap-2 text-sm text-fg-subtle" role="status">
                <Bot className="size-4 animate-pulse" aria-hidden />
                {tr('ИИ думает…')}
              </p>
            )}
            {run.isError && (
              <div role="alert" className="grid gap-2">
                <Note tone="danger">{errText(run.error, tr('Не удалось получить ответ'))}</Note>
                <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => run.mutate(turns)}>
                  {tr('Повторить запрос')}
                </Button>
              </div>
            )}
            {result && o && (
              <section aria-label={tr('Ответ ИИ')} className="rounded-2xl border-2 border-dashed border-brand-500/50 bg-primary-soft/40 p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Badge tone={o.tone} dot>
                    {o.label}
                  </Badge>
                  <span className="text-xs text-fg-subtle">{o.hint}</span>
                </div>
                {result.reply ? (
                  <p className="whitespace-pre-wrap text-[14px] text-fg">{result.reply}</p>
                ) : (
                  <p className="text-sm italic text-fg-subtle">{tr('ИИ не подготовил текст ответа.')}</p>
                )}
                {result.reply && (
                  <Button size="sm" variant="secondary" className="mt-3" onClick={useReply}>
                    <MessageSquarePlus />
                    {tr('Использовать как реплику центра')}
                  </Button>
                )}
              </section>
            )}
            <div ref={end} />
          </div>
          <div className="border-t border-line p-3">
            <div className="flex items-end gap-2">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    ask();
                  }
                }}
                rows={2}
                maxLength={2000}
                aria-label={tr('Сообщение клиента')}
                placeholder={tr('Сообщение от имени клиента… (Enter — отправить)')}
                className="min-h-[3.25rem] resize-none"
              />
              <Button onClick={ask} disabled={!text.trim()} loading={run.isPending} aria-label={tr('Отправить в песочницу')}>
                <Send />
                <span className="hidden sm:inline">{tr('Спросить ИИ')}</span>
              </Button>
            </div>
            {turns.length >= MAX_TURNS && (
              <p className="mt-1 text-xs text-fg-subtle">
                {tr('ИИ учитывает последние')} {MAX_TURNS} {tr('реплик.')}
              </p>
            )}
          </div>
        </Card>

        <Card className="p-4 sm:p-5 grid content-start gap-3 text-sm" aria-label={tr('Разбор ответа')}>
          <h2 className="font-bold">{tr('Разбор ответа')}</h2>
          {!result ? (
            <p className="text-fg-subtle">{tr('После ответа здесь появятся намерение клиента, использованные факты, предварительная заявка и стоимость.')}</p>
          ) : (
            <dl className="grid gap-3">
              <div>
                <dt className="text-xs font-semibold text-fg-subtle">{tr('Намерение')}</dt>
                <dd>
                  {INTENT[result.intent] ?? result.intent} {tr('· язык')} {result.language.toUpperCase()}
                </dd>
              </div>
              {result.handoff && (
                <div>
                  <dt className="text-xs font-semibold text-fg-subtle">{tr('Причина передачи человеку')}</dt>
                  <dd className="text-danger">{result.handoffReason ?? tr('не указана')}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs font-semibold text-fg-subtle">{tr('Использованные факты')}</dt>
                <dd>
                  {result.facts.length ? (
                    <ul className="grid gap-1">
                      {result.facts.map((f) => (
                        <li key={f.ref}>
                          <span className="mr-1.5 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]">{f.ref}</span>
                          {f.title}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-fg-subtle">{tr('Ни один (ответ без опоры на базу знаний)')}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-fg-subtle">{tr('Заявка (предпросмотр, не создаётся)')}</dt>
                <dd>
                  {result.lead ? (
                    <ul className="grid gap-0.5">
                      <li>
                        {tr('Родитель:')} {result.lead.parentName ?? '—'}
                      </li>
                      <li>
                        {tr('Ребёнок:')} {result.lead.childName ?? '—'}
                      </li>
                      <li>
                        {tr('Возраст:')} {result.lead.childAge ?? '—'}
                      </li>
                      <li>
                        {tr('Интерес:')} {result.lead.interest ?? '—'}
                      </li>
                    </ul>
                  ) : (
                    <span className="text-fg-subtle">{tr('ИИ не собирает заявку в этом диалоге')}</span>
                  )}
                </dd>
              </div>
              {result.blocked.length > 0 && (
                <div>
                  <dt className="text-xs font-semibold text-fg-subtle">{tr('Сработала защита')}</dt>
                  <dd>{result.blocked.join(', ')}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs font-semibold text-fg-subtle">{tr('Стоимость запроса')}</dt>
                <dd className="tabular">{usd(result.costUsd, 5)}</dd>
              </div>
            </dl>
          )}
        </Card>
      </div>
    </div>
  );
}

type Mode2 = 'sandbox' | 'access';

export default function TestChatPage() {
  const [mode, setMode] = React.useState<Mode2>('sandbox');
  return (
    <div className="grid gap-4">
      <Segmented<Mode2>
        className="justify-self-start"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'sandbox', label: tr('Песочница WhatsApp') },
          { value: 'access', label: tr('Проверка доступа') },
        ]}
      />
      {mode === 'sandbox' ? <WhatsAppSandbox /> : <AccessCheckChat />}
    </div>
  );
}
