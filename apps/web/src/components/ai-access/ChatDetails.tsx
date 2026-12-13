import { CheckCircle2, ShieldX } from 'lucide-react';
import { Card } from '@/components/ui/surface';
import { fmtMs, type DataChatResult, type ToolCall } from '@/lib/ai-access';
import { tr } from '@/lib/i18n';

const num = (n: number | null) => (n === null ? tr('нет данных') : String(n));

/** What the AI actually did for one answer: tools (allowed / blocked), categories, records, time, tokens, cost. */
export function ChatDetails({ result, categories }: { result: DataChatResult | null; categories: Record<string, string> | undefined }) {
  const records = result?.calls.filter((c) => c.allowed).reduce((s, c) => s + c.records, 0) ?? 0;
  return (
    <Card className="grid content-start gap-3 p-4 text-sm sm:p-5" aria-label={tr('Детали ответа')}>
      <h2 className="font-bold">{tr('Детали ответа')}</h2>
      {!result ? (
        <p className="text-fg-subtle">{tr('После ответа здесь появятся вызванные инструменты, категории данных, число записей, время, токены и стоимость.')}</p>
      ) : (
        <dl className="grid gap-3">
          <div>
            <dt className="text-xs font-semibold text-fg-subtle">{tr('Вызванные инструменты')}</dt>
            <dd>
              {result.calls.length ? (
                <ul className="grid gap-1.5" aria-label={tr('Вызванные инструменты')}>
                  {result.calls.map((c, i) => (
                    <CallRow key={i} c={c} categories={categories} />
                  ))}
                </ul>
              ) : (
                <span className="text-fg-subtle">{tr('ИИ не обращался к данным')}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-fg-subtle">{tr('Использованные категории данных')}</dt>
            <dd>
              {result.categories.length ? result.categories.map((c) => categories?.[c] ?? c).join(', ') : <span className="text-fg-subtle">{tr('нет')}</span>}
            </dd>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <dt className="text-xs font-semibold text-fg-subtle">{tr('Записей получено')}</dt>
              <dd className="tabular">{records}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-fg-subtle">{tr('Время ответа')}</dt>
              <dd className="tabular">{fmtMs(result.durationMs)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-fg-subtle">{tr('Токены (вход / выход)')}</dt>
              <dd className="tabular">
                {result.usage.inputTokens === null && result.usage.outputTokens === null
                  ? tr('нет данных')
                  : `${num(result.usage.inputTokens)} / ${num(result.usage.outputTokens)}`}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-fg-subtle">{tr('Стоимость')}</dt>
              <dd className="tabular">{result.usage.costUsd === null ? tr('нет данных') : `$${result.usage.costUsd.toFixed(5)}`}</dd>
            </div>
          </div>
          <div>
            <dt className="text-xs font-semibold text-fg-subtle">{tr('Провайдер и модель')}</dt>
            <dd className="break-all">
              {result.provider} · {result.model}
            </dd>
          </div>
        </dl>
      )}
    </Card>
  );
}

function CallRow({ c, categories }: { c: ToolCall; categories: Record<string, string> | undefined }) {
  return (
    <li className={`rounded-lg border px-2.5 py-1.5 ${c.allowed ? 'border-line' : 'border-danger/30 bg-danger-soft'}`}>
      <p className="flex items-center gap-1.5 font-medium">
        {c.allowed ? (
          <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden />
        ) : (
          <ShieldX className="size-3.5 shrink-0 text-danger" aria-hidden />
        )}
        <span className="break-all font-mono text-[12px]">{c.tool}</span>
        <span className="ml-auto shrink-0 text-xs font-semibold">{c.allowed ? tr('разрешено') : tr('заблокировано')}</span>
      </p>
      <p className="mt-0.5 text-xs text-fg-subtle">
        {c.category ? (categories?.[c.category] ?? c.category) : '—'}
        {c.allowed ? ` · ${tr('записей')}: ${c.records} · ${fmtMs(c.durationMs)}` : ''}
      </p>
      {!c.allowed && c.reason && (
        <p className="mt-0.5 text-xs text-danger">
          {tr('Причина:')} {c.reason}
        </p>
      )}
    </li>
  );
}
