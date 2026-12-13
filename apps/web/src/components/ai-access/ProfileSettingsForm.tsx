import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';
import { Note, SwitchRow } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { Card } from '@/components/ui/surface';
import { errText } from '@/lib/ai-admin';
import { AI_KEY, type DataAccessOverview, LEVEL_LABEL, LEVEL_RANK, type ProfileSettings, type ProfileView } from '@/lib/ai-access';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';

interface Form {
  enabled: boolean;
  dataAccessEnabled: boolean;
  provider: string;
  model: string;
  systemPrompt: string;
  language: string;
  style: string;
  maxAnswerTokens: string;
  maxRecords: string;
  maxToolCalls: string;
  dailyRequestLimit: string;
  dailyBudgetUsd: string;
  allTools: boolean;
  tools: string[];
}

const toForm = (s: ProfileSettings): Form => ({
  enabled: s.enabled,
  dataAccessEnabled: s.dataAccessEnabled,
  provider: s.provider,
  model: s.model ?? '',
  systemPrompt: s.systemPrompt ?? '',
  language: s.language,
  style: s.style,
  maxAnswerTokens: String(s.maxAnswerTokens),
  maxRecords: String(s.maxRecords),
  maxToolCalls: String(s.maxToolCalls),
  dailyRequestLimit: String(s.dailyRequestLimit),
  dailyBudgetUsd: String(s.dailyBudgetUsd),
  allTools: s.allowedTools === null,
  tools: s.allowedTools ?? [],
});

const intIn = (v: string, lo: number, hi: number) => /^\d+$/.test(v.trim()) && Number(v) >= lo && Number(v) <= hi;

function validate(f: Form) {
  const e: Partial<Record<keyof Form, string>> = {};
  if (f.model.trim() && !/^[a-z0-9._-]{2,80}$/i.test(f.model.trim())) e.model = tr('Латиница, цифры, точка, дефис; 2–80 символов');
  if (f.systemPrompt.length > 4000) e.systemPrompt = tr('Не длиннее 4000 символов');
  if (!intIn(f.maxAnswerTokens, 100, 4000)) e.maxAnswerTokens = tr('Целое число от 100 до 4000');
  if (!intIn(f.maxRecords, 1, 100)) e.maxRecords = tr('Целое число от 1 до 100');
  if (!intIn(f.maxToolCalls, 0, 12)) e.maxToolCalls = tr('Целое число от 0 до 12');
  if (!intIn(f.dailyRequestLimit, 1, 5000)) e.dailyRequestLimit = tr('Целое число от 1 до 5000');
  const b = Number(f.dailyBudgetUsd);
  if (f.dailyBudgetUsd.trim() === '' || !Number.isFinite(b) || b < 0 || b > 500 || Math.abs(b * 100 - Math.round(b * 100)) > 1e-6)
    e.dailyBudgetUsd = tr('От 0 до 500 долларов, не больше двух знаков после запятой');
  return e;
}

export function ProfileSettingsForm({ view, data }: { view: ProfileView; data: DataAccessOverview }) {
  const qc = useQueryClient();
  const [form, setForm] = React.useState<Form>(() => toForm(view.settings));
  const sig = JSON.stringify(view.settings);
  React.useEffect(() => setForm(toForm(view.settings)), [view.profile, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = useMutation({
    mutationFn: (f: Form) =>
      api(`/ai-admin/data-access/${view.profile}/settings`, {
        method: 'PUT',
        body: {
          enabled: f.enabled,
          dataAccessEnabled: f.dataAccessEnabled,
          provider: f.provider,
          model: f.model.trim() || null,
          systemPrompt: f.systemPrompt.trim() || null,
          language: f.language,
          style: f.style,
          maxAnswerTokens: Number(f.maxAnswerTokens),
          maxRecords: Number(f.maxRecords),
          maxToolCalls: Number(f.maxToolCalls),
          dailyRequestLimit: Number(f.dailyRequestLimit),
          dailyBudgetUsd: Number(f.dailyBudgetUsd),
          allowedTools: f.allTools ? null : f.tools,
        },
      }),
    onSuccess: () => {
      toast.success(tr('Настройки сохранены'));
      void qc.invalidateQueries({ queryKey: [AI_KEY] });
    },
    onError: (e) => toast.error(errText(e)),
  });

  // tools whose category this profile can ever reach (by the code ceiling), and whether the current level already allows them
  const reachable = data.tools.filter((t) => LEVEL_RANK[view.ceiling[t.category] ?? 'no_access'] >= LEVEL_RANK[t.minLevel]);
  const active = (t: (typeof reachable)[number]) => LEVEL_RANK[view.effective[t.category] ?? 'no_access'] >= LEVEL_RANK[t.minLevel];
  const errors = validate(form);
  const invalid = Object.keys(errors).length > 0;
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(view.settings));
  const wa = view.profile === 'whatsapp';
  const name = data.labels.profiles[view.profile];

  return (
    <form
      className="grid gap-4"
      aria-label={tr('Настройки профиля «{0}»', name)}
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) save.mutate(form);
      }}
    >
      <Card className="grid gap-5 p-4 sm:p-5">
        <h2 className="font-bold">{tr('Настройки профиля')}</h2>
        <SwitchRow
          label={tr('Профиль включён')}
          description={tr('Выключенный профиль отвечает отказом «ИИ отключён».')}
          checked={form.enabled}
          onChange={(v) => set('enabled', v)}
        />
        <SwitchRow
          label={tr('Доступ к данным для этого профиля')}
          description={tr('Выключите, чтобы этот ИИ не обращался к данным центра совсем.')}
          checked={form.dataAccessEnabled}
          onChange={(v) => set('dataAccessEnabled', v)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Провайдер ИИ')} hint={wa ? tr('WhatsApp-ассистент работает только через DeepSeek.') : undefined}>
            <NativeSelect value={form.provider} onChange={(e) => set('provider', e.target.value)}>
              <option value="deepseek">DeepSeek</option>
              <option value="anthropic" disabled={wa}>
                Anthropic (Claude)
              </option>
            </NativeSelect>
          </Field>
          <Field label={tr('Модель')} error={errors.model} hint={tr('Пусто — модель по умолчанию.')}>
            <Input
              value={form.model}
              onChange={(e) => set('model', e.target.value)}
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!!errors.model || undefined}
            />
          </Field>
          <Field label={tr('Язык ответов')}>
            <NativeSelect value={form.language} onChange={(e) => set('language', e.target.value)}>
              <option value="auto">{tr('Как у собеседника')}</option>
              <option value="ru">Русский</option>
              <option value="kk">Қазақша</option>
              <option value="en">English</option>
            </NativeSelect>
          </Field>
          <Field label={tr('Стиль')}>
            <NativeSelect value={form.style} onChange={(e) => set('style', e.target.value)}>
              <option value="friendly">{tr('Дружелюбный')}</option>
              <option value="formal">{tr('Деловой')}</option>
              <option value="brief">{tr('Краткий')}</option>
            </NativeSelect>
          </Field>
        </div>
        <Field
          label={tr('Системный промпт')}
          error={errors.systemPrompt}
          hint={tr('{0} / 4000. Только манера общения и правила; доступ к данным этим текстом расширить нельзя.', form.systemPrompt.length)}
        >
          <Textarea
            value={form.systemPrompt}
            rows={5}
            onChange={(e) => set('systemPrompt', e.target.value)}
            aria-invalid={!!errors.systemPrompt || undefined}
          />
        </Field>
      </Card>

      <Card className="grid gap-4 p-4 sm:p-5">
        <h2 className="font-bold">{tr('Лимиты')}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ['maxAnswerTokens', tr('Максимум токенов в ответе')],
              ['maxRecords', tr('Максимум записей за запрос')],
              ['maxToolCalls', tr('Максимум обращений к данным')],
              ['dailyRequestLimit', tr('Вопросов в сутки на человека')],
              ['dailyBudgetUsd', tr('Бюджет в сутки, $')],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label} error={errors[k]}>
              <Input
                value={form[k]}
                inputMode={k === 'dailyBudgetUsd' ? 'decimal' : 'numeric'}
                onChange={(e) => set(k, e.target.value.replace(',', '.'))}
                aria-invalid={!!errors[k] || undefined}
              />
            </Field>
          ))}
        </div>
      </Card>

      <Card className="grid gap-3 p-4 sm:p-5">
        <h2 className="font-bold">{tr('Разрешённые инструменты')}</h2>
        <p className="text-sm text-fg-subtle">
          {tr('Инструмент — это один вид запроса к данным. Показаны только те, до которых этот профиль может дотянуться по ограничениям безопасности.')}
        </p>
        <SwitchRow
          label={tr('Все разрешённые')}
          description={tr('ИИ может пользоваться любым инструментом, который разрешён правами выше. Выключите, чтобы выбрать вручную.')}
          checked={form.allTools}
          onChange={(v) => setForm((f) => ({ ...f, allTools: v, tools: v || f.tools.length ? f.tools : reachable.map((t) => t.name) }))}
        />
        {reachable.length === 0 ? (
          <Note tone="info">{tr('Для этого профиля нет доступных инструментов.')}</Note>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2" aria-label={tr('Инструменты')}>
            {reachable.map((t) => {
              const id = `tool-${view.profile}-${t.name}`;
              const checked = form.allTools || form.tools.includes(t.name);
              return (
                <li key={t.name} className="flex items-start gap-2.5 rounded-xl border border-line px-3 py-2">
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={form.allTools}
                    onCheckedChange={(v) => set('tools', v ? [...form.tools, t.name] : form.tools.filter((x) => x !== t.name))}
                    className="mt-0.5"
                  />
                  <label htmlFor={id} className="min-w-0 text-sm">
                    <span className="block font-semibold">
                      <span className="font-mono text-[12.5px]">{t.name}</span>
                    </span>
                    <span className="block text-[13px] text-fg-subtle">{t.description}</span>
                    {!active(t) && (
                      <span className="block text-xs text-warning">
                        {tr('Сейчас не работает: «{0}» ниже уровня «{1}»', data.labels.categories[t.category], LEVEL_LABEL[t.minLevel])}
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 p-3 shadow-card backdrop-blur lg:bottom-4">
        <Button type="submit" loading={save.isPending} disabled={!dirty || invalid}>
          {tr('Сохранить настройки')}
        </Button>
        <Button type="button" variant="ghost" disabled={!dirty || save.isPending} onClick={() => setForm(toForm(view.settings))}>
          {tr('Сбросить')}
        </Button>
        <span className="text-sm text-fg-subtle">
          {invalid ? tr('Исправьте ошибки в полях') : dirty ? tr('Есть несохранённые изменения') : tr('Все изменения сохранены')}
        </span>
      </div>
    </form>
  );
}
