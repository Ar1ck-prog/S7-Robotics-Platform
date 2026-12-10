import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Note, SwitchRow } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/data';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Card, Skeleton } from '@/components/ui/surface';
import { type AiSettings, errText, fetchSettings, KEY, MODE_HINT, MODE_LABEL, type Mode, saveSettings } from '@/lib/ai-admin';
import { tr } from '@/lib/i18n';

type Form = Omit<AiSettings, 'updatedAt' | 'dailyBudgetUsd' | 'maxRepliesPerHour' | 'retentionDays' | 'persona'> & {
  persona: string;
  dailyBudgetUsd: string;
  maxRepliesPerHour: string;
  retentionDays: string;
};

const toForm = (s: AiSettings): Form => ({
  aiEnabled: s.aiEnabled,
  autoSendEnabled: s.autoSendEnabled,
  defaultMode: s.defaultMode,
  model: s.model,
  persona: s.persona ?? '',
  publishCatalog: s.publishCatalog,
  createLeads: s.createLeads,
  dailyBudgetUsd: String(s.dailyBudgetUsd),
  maxRepliesPerHour: String(s.maxRepliesPerHour),
  retentionDays: String(s.retentionDays),
});

function validate(f: Form) {
  const e: Partial<Record<keyof Form, string>> = {};
  if (!/^[a-z0-9._-]{2,80}$/i.test(f.model)) e.model = tr('Латиница, цифры, точка, дефис; 2–80 символов');
  if (f.persona.length > 2000) e.persona = tr('Не длиннее 2000 символов');
  const b = Number(f.dailyBudgetUsd);
  if (f.dailyBudgetUsd.trim() === '' || !Number.isFinite(b) || b < 0 || b > 100 || Math.abs(b * 100 - Math.round(b * 100)) > 1e-6)
    e.dailyBudgetUsd = tr('От 0 до 100 долларов, не больше двух знаков после запятой');
  const r = Number(f.maxRepliesPerHour);
  if (!Number.isInteger(r) || r < 1 || r > 60) e.maxRepliesPerHour = tr('Целое число от 1 до 60');
  const d = Number(f.retentionDays);
  if (!Number.isInteger(d) || d < 7 || d > 1095) e.retentionDays = tr('Целое число от 7 до 1095');
  return e;
}

export default function BehaviorPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [KEY, 'settings'], queryFn: fetchSettings });
  const [form, setForm] = React.useState<Form | null>(null);
  const [confirmAuto, setConfirmAuto] = React.useState(false);
  React.useEffect(() => {
    if (q.data && !form) setForm(toForm(q.data));
  }, [q.data, form]);
  const save = useMutation({
    mutationFn: (f: Form) =>
      saveSettings({
        aiEnabled: f.aiEnabled,
        autoSendEnabled: f.autoSendEnabled,
        defaultMode: f.defaultMode,
        model: f.model.trim(),
        persona: f.persona.trim() || null,
        publishCatalog: f.publishCatalog,
        createLeads: f.createLeads,
        dailyBudgetUsd: Number(f.dailyBudgetUsd),
        maxRepliesPerHour: Number(f.maxRepliesPerHour),
        retentionDays: Number(f.retentionDays),
      }),
    onSuccess: (s) => {
      toast.success(tr('Настройки сохранены'));
      setForm(toForm(s));
      void qc.invalidateQueries({ queryKey: [KEY] });
    },
    onError: (e) => toast.error(errText(e)),
  });

  if (q.isLoading || (q.data && !form)) return <Skeleton className="h-[32rem] rounded-2xl" />;
  if (q.isError || !q.data || !form) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const errors = validate(form);
  const invalid = Object.keys(errors).length > 0;
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(q.data));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const turningAutoOn = form.autoSendEnabled && !q.data.autoSendEnabled;
  const submit = () => {
    if (turningAutoOn && !confirmAuto) return setConfirmAuto(true);
    setConfirmAuto(false);
    save.mutate(form);
  };

  return (
    <form
      className="mx-auto grid max-w-3xl gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) submit();
      }}
    >
      <Card className="p-4 sm:p-5 grid gap-5">
        <h2 className="font-bold">{tr('Включение и отправка')}</h2>
        <SwitchRow
          label={tr('ИИ включён')}
          description={tr('Главный выключатель. Когда выключен, ИИ ничего не пишет, а неотправленные черновики отменяются.')}
          checked={form.aiEnabled}
          onChange={(v) => set('aiEnabled', v)}
        />
        <div className="grid gap-3">
          <SwitchRow
            label={tr('Автоотправка ответов')}
            description={tr('Позволяет ИИ отвечать без одобрения в переписках с режимом «Авто».')}
            checked={form.autoSendEnabled}
            onChange={(v) => set('autoSendEnabled', v)}
          />
          {form.autoSendEnabled && (
            <Note tone="warning" className="flex items-start gap-2">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {tr(
                  'ИИ сможет сам писать клиентам от имени центра. Сначала проверьте ответы в «Тестовом чате» и базу знаний. Если ИИ не уверен, он по-прежнему передаёт диалог человеку.',
                )}
              </span>
            </Note>
          )}
        </div>
        <Field label={tr('Режим новых переписок')} hint={MODE_HINT[form.defaultMode]}>
          <NativeSelect value={form.defaultMode} onChange={(e) => set('defaultMode', e.target.value as Mode)}>
            {(['approval', 'manual', 'auto'] as Mode[]).map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </Card>

      <Card className="p-4 sm:p-5 grid gap-5">
        <h2 className="font-bold">{tr('Знания и заявки')}</h2>
        <SwitchRow
          label={tr('Публиковать каталог из CRM')}
          description={tr('ИИ узнаёт названия курсов, возраст, филиалы и свободные места в группах. Цены сюда не входят: они только в базе знаний.')}
          checked={form.publishCatalog}
          onChange={(v) => set('publishCatalog', v)}
        />
        <SwitchRow
          label={tr('Предлагать заявки (создаёт администратор)')}
          description={tr(
            'Когда клиент хочет записаться, ИИ готовит предложение заявки в переписке. Заявка в CRM создаётся только после того, как администратор подтвердит её.',
          )}
          checked={form.createLeads}
          onChange={(v) => set('createLeads', v)}
        />
        <Field
          label={tr('Тон и правила')}
          error={errors.persona}
          hint={tr('{0} / 2000. Здесь только манера общения. Факты (цены, адрес) добавляйте в базу знаний.', form.persona.length)}
        >
          <Textarea
            value={form.persona}
            rows={6}
            onChange={(e) => set('persona', e.target.value)}
            placeholder={tr('Например: обращайся на «вы», пиши коротко и дружелюбно, не обещай скидок.')}
            aria-invalid={!!errors.persona || undefined}
          />
        </Field>
      </Card>

      <Card className="p-4 sm:p-5 grid gap-5">
        <h2 className="font-bold">{tr('Модель и лимиты')}</h2>
        <Field label={tr('Модель')} error={errors.model} hint={tr('Если в «Интеграциях» для DeepSeek задана своя модель, используется она.')}>
          <Input
            value={form.model}
            onChange={(e) => set('model', e.target.value)}
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={!!errors.model || undefined}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={tr('Бюджет в сутки, $')} error={errors.dailyBudgetUsd}>
            <Input
              value={form.dailyBudgetUsd}
              inputMode="decimal"
              onChange={(e) => set('dailyBudgetUsd', e.target.value.replace(',', '.'))}
              aria-invalid={!!errors.dailyBudgetUsd || undefined}
            />
          </Field>
          <Field label={tr('Ответов в час на диалог')} error={errors.maxRepliesPerHour}>
            <Input
              value={form.maxRepliesPerHour}
              inputMode="numeric"
              onChange={(e) => set('maxRepliesPerHour', e.target.value)}
              aria-invalid={!!errors.maxRepliesPerHour || undefined}
            />
          </Field>
          <Field label={tr('Хранить переписки, дней')} error={errors.retentionDays}>
            <Input
              value={form.retentionDays}
              inputMode="numeric"
              onChange={(e) => set('retentionDays', e.target.value)}
              aria-invalid={!!errors.retentionDays || undefined}
            />
          </Field>
        </div>
      </Card>

      <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 p-3 shadow-card backdrop-blur lg:bottom-4">
        <Button type="submit" loading={save.isPending} disabled={!dirty || invalid}>
          {tr('Сохранить')}
        </Button>
        <Button type="button" variant="ghost" disabled={!dirty || save.isPending} onClick={() => setForm(toForm(q.data))}>
          {tr('Сбросить')}
        </Button>
        <span className="text-sm text-fg-subtle">
          {invalid ? tr('Исправьте ошибки в полях') : dirty ? tr('Есть несохранённые изменения') : tr('Все изменения сохранены')}
        </span>
      </div>

      <ConfirmDialog
        open={confirmAuto}
        onOpenChange={setConfirmAuto}
        title={tr('Включить автоотправку?')}
        description={tr('В переписках с режимом «Авто» ИИ будет отвечать клиентам без вашего одобрения.')}
        confirmText={tr('Сохранить и включить')}
        loading={save.isPending}
        onConfirm={submit}
      />
    </form>
  );
}
