import { FileSearch, Sparkles, TriangleAlert, X } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox, Textarea } from '@/components/ui/form';
import { Badge } from '@/components/ui/surface';
import { useAi } from '@/lib/ai';
import { api, ApiError } from '@/lib/api';
import { tr } from '@/lib/i18n';

interface Review {
  summary: string;
  issues: { severity: 'high' | 'medium' | 'low'; clause: string; problem: string; suggestion: string }[];
  unknownPlaceholders: string[];
}

const SEVERITY: Record<Review['issues'][number]['severity'], { tone: 'danger' | 'warning' | 'neutral'; label: string }> = {
  high: { tone: 'danger', label: tr('Важно') },
  medium: { tone: 'warning', label: tr('Стоит поправить') },
  low: { tone: 'neutral', label: tr('Мелочь') },
};

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('ИИ сейчас недоступен'));

function UnknownPlaceholders({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span>
        {tr('Таких подстановок система не знает — в договоре они останутся пустыми:')}{' '}
        <span className="font-mono">{list.map((p) => `{{${p}}}`).join(', ')}</span>
      </span>
    </div>
  );
}

/**
 * AI inside the contract template editor: draft a template from a plain description (optionally reworking the
 * current text) and review a text for gaps and risks. Only known {{placeholders}} are filled in later.
 */
export function AiContractTools({ name, body, onApply }: { name: string; body: string; onApply: (v: { name: string; body: string }) => void }) {
  const ai = useAi();
  const [mode, setMode] = React.useState<'compose' | 'review' | null>(null);
  const [text, setText] = React.useState('');
  const [useBase, setUseBase] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notes, setNotes] = React.useState<{ notes: string[]; unknown: string[] } | null>(null);
  const [review, setReview] = React.useState<Review | null>(null);
  if (!ai.enabled) return null;
  const hasText = body.replace(/^#.*$/m, '').trim().length >= 50;

  const compose = async () => {
    setBusy(true);
    try {
      const r = await api<{ name: string; body: string; notes: string[]; unknownPlaceholders: string[] }>('/ai/contracts/template', {
        method: 'POST',
        body: { instructions: text.trim(), baseBody: useBase && hasText ? body : undefined },
      });
      const before = { name, body };
      onApply({ name: name.trim() || r.name, body: r.body });
      setNotes({ notes: r.notes, unknown: r.unknownPlaceholders });
      setMode(null);
      toast.success(tr('Черновик договора готов — прочитайте его целиком'), {
        action: { label: tr('Вернуть'), onClick: () => onApply(before) },
        duration: 8000,
      });
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    setMode('review');
    setReview(null);
    setBusy(true);
    try {
      setReview(await api<Review>('/ai/contracts/review', { method: 'POST', body: { body } }));
    } catch (e) {
      toast.error(errText(e));
      setMode(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai-aurora grid gap-3 rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto flex items-center gap-1.5 text-sm font-bold text-fg">
          <Sparkles className="size-4 text-brand-500" /> {tr('ИИ-юрист')}
        </span>
        <Button type="button" size="sm" variant={mode === 'compose' ? 'soft' : 'secondary'} onClick={() => setMode(mode === 'compose' ? null : 'compose')}>
          <Sparkles /> {tr('Составить с ИИ')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!hasText || busy}
          title={hasText ? undefined : tr('Сначала нужен текст договора')}
          onClick={check}
        >
          <FileSearch /> {tr('Проверить с ИИ')}
        </Button>
      </div>

      {mode === 'compose' && (
        <div className="grid gap-2">
          <Textarea
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={3000}
            autoFocus
            placeholder={tr('Опишите договор: на учебный год, оплата помесячно до 5 числа, возврат за пропуски по болезни со справкой…')}
            aria-label={tr('Какой договор нужен')}
          />
          <div className="flex flex-wrap items-center gap-3">
            {hasText && (
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-fg-muted">
                <Checkbox checked={useBase} onCheckedChange={(v) => setUseBase(v === true)} /> {tr('Доработать текущий текст')}
              </label>
            )}
            <Button type="button" size="sm" className="ml-auto" loading={busy} disabled={text.trim().length < 5} onClick={compose}>
              {busy ? tr('ИИ пишет договор…') : tr('Составить')}
            </Button>
          </div>
        </div>
      )}

      {notes && mode !== 'review' && (
        <div className="grid gap-2 text-[13px]">
          {notes.notes.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5 text-fg-muted">
              {notes.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          <UnknownPlaceholders list={notes.unknown} />
        </div>
      )}

      {mode === 'review' && (
        <div className="grid gap-2">
          {busy || !review ? (
            <div className="ai-shimmer rounded-lg bg-surface px-3 py-2 text-sm text-fg-subtle">{tr('ИИ читает договор…')}</div>
          ) : (
            <>
              <div className="flex items-start gap-2">
                <p className="flex-1 text-sm text-fg">{review.summary}</p>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={tr('Скрыть проверку')} onClick={() => setMode(null)}>
                  <X />
                </Button>
              </div>
              <UnknownPlaceholders list={review.unknownPlaceholders} />
              {review.issues.length === 0 ? (
                <p className="text-sm text-success">{tr('Серьёзных замечаний нет')}</p>
              ) : (
                <ul className="grid gap-2">
                  {review.issues.map((i, k) => (
                    <li key={k} className="rounded-lg border border-line bg-surface p-2.5 text-[13px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge size="sm" tone={SEVERITY[i.severity].tone}>
                          {SEVERITY[i.severity].label}
                        </Badge>
                        <span className="font-semibold text-fg">{i.clause}</span>
                      </div>
                      <p className="mt-1 text-fg-muted">{i.problem}</p>
                      <p className="mt-1 text-fg">
                        <span className="font-semibold">{tr('Как исправить:')}</span> {i.suggestion}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      <p className="text-[11px] text-fg-subtle">{tr('ИИ помогает с черновиком, но не заменяет юриста. Перед подписанием покажите договор специалисту.')}</p>
    </div>
  );
}
