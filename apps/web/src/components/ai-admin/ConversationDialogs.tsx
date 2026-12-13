import { useMutation } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';
import { Note } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { errText, type LeadSuggestion } from '@/lib/ai-admin';
import { tr } from '@/lib/i18n';

export function CreateLeadDialog({
  conversationId,
  defaultName,
  suggestion,
  open,
  onOpenChange,
  onDone,
}: {
  conversationId: string;
  defaultName: string;
  /** what the AI picked up from the chat; the administrator can still edit everything */
  suggestion?: LeadSuggestion | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [name, setName] = React.useState(defaultName);
  const [childName, setChildName] = React.useState('');
  const [childAge, setChildAge] = React.useState('');
  const [comment, setComment] = React.useState('');
  React.useEffect(() => {
    if (!open) return;
    setName(suggestion?.parentName?.trim() || defaultName);
    setChildName(suggestion?.childName?.trim() ?? '');
    setChildAge(suggestion?.childAge ? String(suggestion.childAge) : '');
    setComment(suggestion?.interest?.trim() ? tr('Интерес: {0}', suggestion.interest.trim()) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const age = childAge.trim() ? Number(childAge) : null;
  const ageBad = age !== null && (!Number.isInteger(age) || age < 2 || age > 18);
  const create = useMutation({
    mutationFn: () =>
      api(`/ai-admin/conversations/${conversationId}/lead`, {
        method: 'POST',
        body: { name: name.trim(), childName: childName.trim() || null, childAge: age, comment: comment.trim() || null },
      }),
    onSuccess: () => {
      toast.success(tr('Заявка создана. Телефон взят из WhatsApp.'));
      onDone();
      onOpenChange(false);
    },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Создать заявку')}
        description={tr('Заявка появится в разделе «Заявки» CRM с источником WhatsApp. Телефон подставится из переписки.')}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button disabled={!name.trim() || ageBad} loading={create.isPending} onClick={() => create.mutate()}>
              {tr('Создать заявку')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Имя родителя')} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr('Имя ребёнка')}>
              <Input value={childName} onChange={(e) => setChildName(e.target.value)} maxLength={160} />
            </Field>
            <Field label={tr('Возраст ребёнка')} error={ageBad ? tr('От 2 до 18 лет') : undefined}>
              <Input value={childAge} onChange={(e) => setChildAge(e.target.value)} inputMode="numeric" placeholder={tr('например, 9')} />
            </Field>
          </div>
          <Field label={tr('Комментарий')}>
            <Textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Right to erasure: irreversible, so the administrator has to type a word. */
export function EraseDialog({
  conversationId,
  label,
  open,
  onOpenChange,
  onDone,
}: {
  conversationId: string;
  label: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [word, setWord] = React.useState('');
  React.useEffect(() => {
    if (!open) setWord('');
  }, [open]);
  const erase = useMutation({
    mutationFn: () => api(`/ai-admin/conversations/${conversationId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(tr('Переписка удалена навсегда'));
      onOpenChange(false);
      onDone();
    },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="sm"
        title={tr('Удалить переписку навсегда?')}
        description={tr(
          'Переписка с «{0}» и все сообщения будут стёрты без возможности восстановления. Это нужно, например, по запросу клиента на удаление данных.',
          label,
        )}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button variant="danger" disabled={word.trim().toUpperCase() !== 'УДАЛИТЬ'} loading={erase.isPending} onClick={() => erase.mutate()}>
              {tr('Удалить навсегда')}
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          <Note tone="warning">{tr('Заявка в CRM не удаляется, если она была создана — удалите её отдельно в «Заявки».')}</Note>
          <Field label={tr('Для подтверждения введите слово УДАЛИТЬ')}>
            <Input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
