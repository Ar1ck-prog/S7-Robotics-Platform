import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Trash2 } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Note, SwitchRow } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/data';
import { Field, Input } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { errText, KEY } from '@/lib/ai-admin';
import { ago } from '@/lib/format';
import { tr } from '@/lib/i18n';

interface Provider {
  provider: string;
  model: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

/** The key is write-only: it is sent once and never shown again (only «••••••••»). */
export function DeepSeekCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [KEY, 'providers'], queryFn: () => api<Provider[]>('/ai/providers') });
  const [apiKey, setApiKey] = React.useState('');
  const [model, setModel] = React.useState<string | null>(null);
  const [confirmDel, setConfirmDel] = React.useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: [KEY] });
    void qc.invalidateQueries({ queryKey: ['ai'] });
  };
  const update = useMutation({
    mutationFn: (body: { apiKey?: string; model?: string; enabled?: boolean }) => api<Provider>('/ai/providers/deepseek', { method: 'PUT', body }),
    onSuccess: (_r, body) => {
      if (body.apiKey) setApiKey('');
      setModel(null);
      refresh();
      toast.success(
        body.apiKey
          ? tr('Ключ DeepSeek сохранён')
          : body.enabled !== undefined
            ? body.enabled
              ? tr('DeepSeek включён')
              : tr('DeepSeek выключен')
            : tr('Настройки DeepSeek сохранены'),
      );
    },
    onError: (e) => toast.error(errText(e)),
  });
  const remove = useMutation({
    mutationFn: () => api('/ai/providers/deepseek/api-key', { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDel(false);
      refresh();
      toast.success(tr('Ключ удалён. ИИ не сможет отвечать.'));
    },
    onError: (e) => toast.error(errText(e)),
  });

  if (q.isLoading) return <Skeleton className="h-64 rounded-2xl" />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data.find((x) => x.provider === 'deepseek');
  if (!p) return <Note tone="warning">{tr('Провайдер DeepSeek не найден в настройках сервера.')}</Note>;
  const keyOk = apiKey.trim().length >= 8;
  const modelValue = model ?? p.model ?? '';

  return (
    <>
      <Card className="p-4 sm:p-5 grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">{tr('DeepSeek: модель для ответов')}</h2>
            <p className="text-sm text-fg-subtle">
              {tr('Ключ шифруется на сервере и после сохранения больше нигде не показывается.')}
              {p.lastCheckedAt && tr(' Использован {0}.', ago(p.lastCheckedAt))}
            </p>
          </div>
          <Badge tone={p.hasApiKey ? (p.enabled ? 'success' : 'warning') : 'neutral'} dot>
            {p.hasApiKey ? (p.enabled ? tr('Ключ активен') : tr('Ключ есть, DeepSeek выключен')) : tr('Ключа нет')}
          </Badge>
        </div>
        <Field
          label={tr('API-ключ')}
          hint={
            p.hasApiKey ? tr('Сохранён: {0}. Введите новый, чтобы заменить.', p.apiKeyMasked ?? '••••••••') : tr('Вставьте ключ из личного кабинета DeepSeek.')
          }
          error={apiKey && !keyOk ? tr('Не короче 8 символов') : undefined}
        >
          <Input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
            placeholder={p.hasApiKey ? '••••••••' : 'sk-…'}
          />
        </Field>
        <Field label={tr('Модель')} hint={tr('Необязательно. Если пусто, берётся модель из «Поведение ИИ».')}>
          <Input
            value={modelValue}
            onChange={(e) => setModel(e.target.value)}
            placeholder="deepseek-chat"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={120}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            loading={update.isPending}
            disabled={!keyOk && model === null}
            onClick={() => update.mutate({ ...(keyOk ? { apiKey: apiKey.trim() } : {}), ...(model !== null && model.trim() ? { model: model.trim() } : {}) })}
          >
            <KeyRound />
            {tr('Сохранить')}
          </Button>
          {p.hasApiKey && (
            <Button variant="danger-soft" onClick={() => setConfirmDel(true)}>
              <Trash2 />
              {tr('Удалить ключ')}
            </Button>
          )}
        </div>
        <SwitchRow
          label={tr('DeepSeek включён')}
          description={tr('Выключите, чтобы временно остановить все запросы к модели, не удаляя ключ.')}
          checked={p.enabled}
          disabled={update.isPending || !p.hasApiKey}
          onChange={(v) => update.mutate({ enabled: v })}
        />
        {p.lastError && (
          <Note tone="danger">
            {tr('Последняя ошибка DeepSeek:')} {p.lastError}
          </Note>
        )}
      </Card>
      <ConfirmDialog
        open={confirmDel}
        onOpenChange={setConfirmDel}
        title={tr('Удалить ключ DeepSeek?')}
        description={tr('ИИ перестанет отвечать клиентам, пока вы не добавите новый ключ. Старый ключ восстановить нельзя.')}
        confirmText={tr('Удалить ключ')}
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
