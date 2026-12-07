import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Sparkles } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, Switch, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge } from '@/components/ui/surface';
import { useAi } from '@/lib/ai';
import { api, ApiError } from '@/lib/api';
import { tr } from '@/lib/i18n';

interface OutlineLesson {
  number: number;
  topic: string;
  goal: string;
}

const isPlaceholder = (topic: string) => !topic.trim() || /^Урок \d+$/.test(topic.trim()); // i18n-ignore: stored default topic

/**
 * «Составить программу с ИИ»: the model proposes topics and goals for a run of lessons, the admin reviews
 * the list, then it fills the empty cards. Lessons already written by hand stay as they are unless asked.
 */
export function AiProgramOutline({ programId, lessons }: { programId: string; lessons: { number: number; topic: string }[] }) {
  const ai = useAi();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [count, setCount] = React.useState(12);
  const [start, setStart] = React.useState(1);
  const [text, setText] = React.useState('');
  const [preview, setPreview] = React.useState<OutlineLesson[] | null>(null);
  const [overwrite, setOverwrite] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  if (!ai.enabled) return null;

  const written = new Set(lessons.filter((l) => !isPlaceholder(l.topic)).map((l) => l.number));
  const reset = () => {
    const firstEmpty = [...lessons].sort((a, b) => a.number - b.number).find((l) => isPlaceholder(l.topic));
    setStart(firstEmpty?.number ?? (lessons.length ? Math.max(...lessons.map((l) => l.number)) + 1 : 1));
    setCount(Math.min(120, Math.max(1, lessons.filter((l) => isPlaceholder(l.topic)).length || 12)));
    setPreview(null);
    setOverwrite(false);
  };
  const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('ИИ сейчас недоступен'));

  const generate = async () => {
    setBusy(true);
    try {
      const r = await api<{ lessons: OutlineLesson[] }>(`/ai/methodology/programs/${programId}/outline`, {
        method: 'POST',
        body: { count, startNumber: start, instructions: text.trim() || undefined },
      });
      setPreview(r.lessons);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await api<{ created: number; updated: number; kept: number }>(`/ai/methodology/programs/${programId}/outline/apply`, {
        method: 'POST',
        body: { lessons: preview, overwrite },
      });
      qc.invalidateQueries({ queryKey: ['program', programId] });
      toast.success(tr('Готово: новых уроков {0}, заполнено {1}, оставлено как было {2}', r.created, r.updated, r.kept));
      setOpen(false);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const keptCount = preview && !overwrite ? preview.filter((l) => written.has(l.number)).length : 0;

  return (
    <>
      <Button
        variant="soft"
        className="ai-shimmer"
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <Sparkles /> {tr('Программа с ИИ')}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent
          size={preview ? 'lg' : 'sm'}
          title={tr('Составить программу с ИИ')}
          description={
            preview
              ? tr('Проверьте темы. Пустые карточки заполнятся, написанные вручную останутся как есть.')
              : tr('ИИ предложит темы и цели уроков по порядку — с учётом курса и уже написанных уроков.')
          }
          footer={
            preview ? (
              <>
                <Button variant="secondary" onClick={() => setPreview(null)} disabled={busy}>
                  <ArrowLeft /> {tr('Назад')}
                </Button>
                <Button loading={busy} onClick={apply}>
                  {tr('Заполнить уроки')}
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                  {tr('Отмена')}
                </Button>
                <Button loading={busy} onClick={generate}>
                  <Sparkles /> {busy ? tr('ИИ работает…') : tr('Предложить темы')}
                </Button>
              </>
            )
          }
        >
          {preview ? (
            <div className="grid gap-3">
              <ol className="grid gap-2">
                {preview.map((l) => {
                  const keep = written.has(l.number) && !overwrite;
                  return (
                    <li key={l.number} className="flex gap-3 rounded-xl border border-line p-3" style={{ opacity: keep ? 0.55 : 1 }}>
                      <span className="tabular grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-sm font-bold text-primary-soft-fg">
                        {l.number}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                          {l.topic}
                          {keep && (
                            <Badge size="sm" tone="neutral">
                              {tr('останется как было')}
                            </Badge>
                          )}
                        </div>
                        <div className="mt-0.5 text-sm text-fg-muted">{l.goal}</div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {preview.some((l) => written.has(l.number)) && (
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-line p-3.5">
                  <span>
                    <span className="block text-sm font-semibold">{tr('Перезаписать написанные уроки')}</span>
                    <span className="block text-[13px] text-fg-subtle">
                      {overwrite ? tr('Тема и цели заменятся у всех уроков из списка') : tr('Не тронем уроков: {0}', keptCount)}
                    </span>
                  </span>
                  <Switch checked={overwrite} onCheckedChange={setOverwrite} aria-label={tr('Перезаписать написанные уроки')} />
                </label>
              )}
            </div>
          ) : (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label={tr('Сколько уроков')}>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={120}
                    value={count}
                    onChange={(e) => setCount(Math.min(120, Math.max(1, Number(e.target.value) || 1)))}
                  />
                </Field>
                <Field label={tr('Начать с урока №')}>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={500}
                    value={start}
                    onChange={(e) => setStart(Math.max(1, Number(e.target.value) || 1))}
                  />
                </Field>
              </div>
              <Field label={tr('Пожелания (необязательно)')} hint={tr('Например: к концу модуля — проект на выставку, побольше соревнований')}>
                <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
              </Field>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
