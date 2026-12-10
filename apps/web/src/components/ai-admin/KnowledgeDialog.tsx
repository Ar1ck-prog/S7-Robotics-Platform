import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';
import { Note, SwitchRow } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { errText, KEY, KIND_LABEL, KINDS, type KnowledgeItem, type KnowledgeKind, LANG_LABEL } from '@/lib/ai-admin';
import { tr } from '@/lib/i18n';

const blank = { kind: 'faq' as KnowledgeKind, title: '', content: '', lang: 'any', published: true };

export function KnowledgeDialog({ item, open, onOpenChange }: { item: KnowledgeItem | null; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [f, setF] = React.useState(blank);
  React.useEffect(() => {
    if (open) setF(item ? { kind: item.kind, title: item.title, content: item.content, lang: item.lang, published: item.published } : blank);
  }, [open, item]);
  const save = useMutation({
    mutationFn: () => (item ? api(`/ai-admin/knowledge/${item.id}`, { method: 'PUT', body: f }) : api('/ai-admin/knowledge', { method: 'POST', body: f })),
    onSuccess: () => {
      toast.success(item ? tr('Запись сохранена') : tr('Запись добавлена'));
      void qc.invalidateQueries({ queryKey: [KEY, 'knowledge'] });
      void qc.invalidateQueries({ queryKey: [KEY, 'knowledge-preview'] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(errText(e)),
  });
  const valid = f.title.trim() && f.content.trim() && f.content.length <= 4000;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        title={item ? tr('Изменить запись') : tr('Новая запись')}
        description={tr('Опубликованные записи ИИ может пересказывать клиентам в WhatsApp. Пишите только то, что можно говорить посторонним.')}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr('Раздел')}>
              <NativeSelect value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as KnowledgeKind })}>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Язык')}>
              <NativeSelect value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}>
                {Object.entries(LANG_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label={tr('Заголовок')} required>
            <Input value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={tr('Например, Стоимость обучения')} />
          </Field>
          <Field label={tr('Текст')} required hint={`${f.content.length} / 4000`}>
            <Textarea value={f.content} rows={6} maxLength={4000} onChange={(e) => setF({ ...f, content: e.target.value })} />
          </Field>
          {f.kind === 'price' && (
            <Note tone="warning">{tr('Цены ИИ знает только отсюда. Тарифы из CRM ему не передаются, поскольку содержат индивидуальные договорённости.')}</Note>
          )}
          <SwitchRow
            label={tr('Опубликовано')}
            description={tr('Неопубликованные записи ИИ не видит.')}
            checked={f.published}
            onChange={(v) => setF({ ...f, published: v })}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
