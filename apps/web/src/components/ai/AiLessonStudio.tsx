import { useQueryClient } from '@tanstack/react-query';
import { Presentation, Sparkles, WandSparkles } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Card } from '@/components/ui/surface';
import { useAi } from '@/lib/ai';
import { api, ApiError } from '@/lib/api';
import type { PlanStage } from '@/lib/domain';
import { tr } from '@/lib/i18n';

export interface LessonDraftResult {
  topic: string;
  goals: string;
  plan: PlanStage[];
  equipment: string;
  parentSummary: string;
  homework: string;
  minutes: number;
}

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('ИИ сейчас недоступен'));

/**
 * The AI methodologist on a lesson card: drafts an empty lesson (or improves a written one) in the style of
 * the program's other lessons, and turns a lesson into a PDF slide deck that lands in «Материалы».
 * The draft only fills the form — nothing is saved until the methodologist presses «Сохранить».
 */
export function AiLessonStudio({
  lessonId,
  placeholder,
  dirty,
  onDraft,
}: {
  lessonId: string;
  /** the card is still empty («Урок 12», no goals) */
  placeholder: boolean;
  /** unsaved edits: slides are built from the saved lesson */
  dirty: boolean;
  onDraft: (d: LessonDraftResult) => void;
}) {
  const ai = useAi();
  const qc = useQueryClient();
  const [mode, setMode] = React.useState<'draft' | 'slides' | null>(null);
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (!ai.enabled) return null;

  const run = async () => {
    setBusy(true);
    try {
      if (mode === 'draft') {
        const d = await api<LessonDraftResult>(`/ai/methodology/lessons/${lessonId}/draft`, {
          method: 'POST',
          body: { instructions: text.trim() || undefined },
        });
        onDraft(d);
        toast.success(tr('Черновик готов — проверьте и сохраните'), { duration: 6000 });
      } else {
        await api(`/ai/methodology/lessons/${lessonId}/slides`, { method: 'POST', body: { instructions: text.trim() || undefined } });
        qc.invalidateQueries({ queryKey: ['mlesson', lessonId] });
        toast.success(tr('Презентация добавлена в материалы урока'));
      }
      setMode(null);
      setText('');
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const slidesBlocked = placeholder ? tr('Сначала заполните тему и цели урока') : dirty ? tr('Сначала сохраните изменения') : null;

  return (
    <Card className="ai-aurora p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-violet-500 text-white shadow-brand">
          <Sparkles className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold text-fg">{tr('ИИ-методист')}</h2>
          <p className="text-sm text-fg-muted">
            {placeholder
              ? tr('Урок пока пустой. ИИ напишет цели, план по минутам, текст для родителей и домашку — в стиле соседних уроков программы.')
              : tr('Улучшит текст урока или соберёт презентацию для детей — PDF сразу попадёт в материалы.')}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" className="ai-shimmer" onClick={() => setMode('draft')} data-testid="ai-lesson-draft">
          <WandSparkles /> {placeholder ? tr('Написать урок с ИИ') : tr('Улучшить с ИИ')}
        </Button>
        <Button size="sm" variant="secondary" disabled={!!slidesBlocked} title={slidesBlocked ?? undefined} onClick={() => setMode('slides')}>
          <Presentation /> {tr('Презентация с ИИ')}
        </Button>
      </div>
      {slidesBlocked && !placeholder && <p className="mt-2 text-xs text-fg-subtle">{slidesBlocked}</p>}

      <Dialog open={!!mode} onOpenChange={(o) => !o && !busy && setMode(null)}>
        <DialogContent
          size="sm"
          title={mode === 'slides' ? tr('Презентация с ИИ') : placeholder ? tr('Написать урок с ИИ') : tr('Улучшить урок с ИИ')}
          description={
            mode === 'slides'
              ? tr('Слайды по теме и плану урока: вопросы детям, задания, игра и итог. Займёт до минуты.')
              : tr('ИИ видит соседние уроки программы и пишет в том же стиле. Ничего не сохранится, пока вы не нажмёте «Сохранить».')
          }
          footer={
            <>
              <Button variant="secondary" onClick={() => setMode(null)} disabled={busy}>
                {tr('Отмена')}
              </Button>
              <Button loading={busy} onClick={run}>
                <Sparkles /> {busy ? tr('ИИ работает…') : tr('Создать')}
              </Button>
            </>
          }
        >
          <Field label={tr('Пожелания (необязательно)')} hint={tr('Например: больше игр, дети 6–7 лет, модель «вентилятор»')}>
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} autoFocus />
          </Field>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
