import { useMutation } from '@tanstack/react-query';
import { WandSparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import { useAi } from '@/lib/ai';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/**
 * «Сделать красиво»: the mentor jots a few words, the assistant turns them into a warm report.
 * The draft replaces the text in place; one tap on «Вернуть» brings the notes back.
 */
export function AiPolishButton({
  lessonId,
  studentId,
  skillIds,
  text,
  onResult,
  className,
}: {
  lessonId: string;
  studentId?: string;
  skillIds?: string[];
  text: string;
  onResult: (text: string) => void;
  className?: string;
}) {
  const ai = useAi();
  const draft = useMutation({
    mutationFn: () => api<{ text: string }>(`/ai/lessons/${lessonId}/feedback-draft`, { method: 'POST', body: { notes: text, studentId, skillIds } }),
    onSuccess: (r) => {
      const before = text;
      onResult(r.text);
      toast.success(tr('Готово — проверьте текст перед отправкой'), { action: { label: tr('Вернуть'), onClick: () => onResult(before) }, duration: 8000 });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('ИИ сейчас недоступен')),
  });
  if (!ai.enabled) return null;
  const tooShort = text.trim().length < 3;
  return (
    <Button
      type="button"
      size="sm"
      variant="soft"
      className={cn('ai-shimmer', className)}
      loading={draft.isPending}
      disabled={tooShort}
      title={tooShort ? tr('Напишите пару слов — ИИ превратит их в отчёт') : undefined}
      onClick={() => draft.mutate()}
    >
      <WandSparkles /> {draft.isPending ? tr('Пишу…') : tr('Сделать красиво')}
    </Button>
  );
}
