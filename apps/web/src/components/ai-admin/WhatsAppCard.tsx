import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX, Copy, ExternalLink, PlugZap, Power, ShieldCheck, Unplug } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Note } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/data';
import { Field, Input } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Badge, Card, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { errText, KEY } from '@/lib/ai-admin';
import { ago } from '@/lib/format';
import { tr } from '@/lib/i18n';

interface Integration {
  configured: boolean;
  enabled: boolean;
  phoneNumberId: string | null;
  businessAccountId: string | null;
  hasAccessToken: boolean;
  hasAppSecret: boolean;
  verifyTokenHint: string | null;
  webhookUrl: string;
  graphVersion: string;
  lastCheckedAt: string | null;
  lastError: string | null;
}
interface TestResult {
  connected: boolean;
  phoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  checks: { name: string; ok: boolean; detail: string | null }[];
  error?: string;
}

const empty = { accessToken: '', phoneNumberId: '', businessAccountId: '', appSecret: '', verifyToken: '' };

/** Secrets live only in this component's state until saved; the server never returns them. */
export function WhatsAppCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [KEY, 'whatsapp-integration'], queryFn: () => api<Integration>('/ai-admin/integrations/whatsapp') });
  const [form, setForm] = React.useState(empty);
  const [result, setResult] = React.useState<TestResult | null>(null);
  const [testError, setTestError] = React.useState<string | null>(null);
  const [confirmOff, setConfirmOff] = React.useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: [KEY] });

  const save = useMutation({
    mutationFn: (extra?: { enabled: boolean }) =>
      api<Integration>('/ai-admin/integrations/whatsapp', {
        method: 'PUT',
        body: { ...Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim())), ...extra },
      }),
    onSuccess: (_r, extra) => {
      setForm(empty);
      refresh();
      toast.success(extra?.enabled ? tr('Интеграция включена') : tr('Настройки WhatsApp сохранены'));
    },
    onError: (e) => toast.error(errText(e, tr('Не удалось сохранить настройки'))),
  });
  const test = useMutation({
    mutationFn: () => api<TestResult>('/ai-admin/integrations/whatsapp/test', { method: 'POST' }),
    onMutate: () => {
      setResult(null);
      setTestError(null);
    },
    onSuccess: (r) => {
      setResult(r);
      refresh();
      if (!r.connected) {
        setTestError(r.error ?? tr('Проверка подключения не удалась'));
        return;
      }
      toast.success(r.verifiedName ? tr('Подключено: {0}', r.verifiedName) : tr('Meta API ответил успешно'));
    },
    onError: (e) => {
      setTestError(errText(e, tr('Проверка подключения не удалась')));
      refresh();
    },
  });
  const disable = useMutation({
    mutationFn: () => api('/ai-admin/integrations/whatsapp', { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmOff(false);
      refresh();
      toast.success(tr('Интеграция отключена. Сообщения не отправляются.'));
    },
    onError: (e) => toast.error(errText(e)),
  });
  const generate = useMutation({
    mutationFn: () => api<{ verifyToken: string }>('/ai-admin/integrations/whatsapp/verify-token', { method: 'POST' }),
    onSuccess: (r) => {
      setForm((v) => ({ ...v, verifyToken: r.verifyToken }));
      toast.success(tr('Создан новый Verify Token. Сохраните настройки и укажите его в Meta.'));
    },
    onError: (e) => toast.error(errText(e)),
  });

  if (q.isLoading) return <Skeleton className="h-96 rounded-2xl" />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((v) => ({ ...v, [k]: e.target.value }));
  const dirty = Object.values(form).some((v) => v.trim());

  return (
    <>
      <Card className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">WhatsApp Business Cloud API</p>
          <p className="text-sm text-fg-subtle">
            {tr('Официальный API Meta. Секреты шифруются и не возвращаются в браузер.')}
            {d.lastCheckedAt && tr(' Проверено {0}.', ago(d.lastCheckedAt))}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={d.enabled ? 'success' : 'neutral'} dot>
            {d.enabled ? tr('Включено') : tr('Отключено')}
          </Badge>
          {!d.enabled && d.configured && (
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate({ enabled: true })}>
              <Power />
              {tr('Включить')}
            </Button>
          )}
        </div>
      </Card>

      <Card className="p-4 sm:p-5 grid gap-4">
        <h2 className="font-semibold">{tr('Параметры Meta')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone Number ID">
            <Input
              value={form.phoneNumberId}
              placeholder={d.phoneNumberId ?? tr('например, 123456789')}
              onChange={set('phoneNumberId')}
              inputMode="numeric"
              autoComplete="off"
            />
          </Field>
          <Field label="WhatsApp Business Account ID" hint={tr('Нужен для списка шаблонов')}>
            <Input
              value={form.businessAccountId}
              placeholder={d.businessAccountId ?? tr('только цифры')}
              onChange={set('businessAccountId')}
              inputMode="numeric"
              autoComplete="off"
            />
          </Field>
        </div>
        <Field label={`Access Token${d.hasAccessToken ? tr(' (сохранён)') : ''}`} hint={tr('Оставьте пустым, чтобы не менять')}>
          <Input type="password" value={form.accessToken} onChange={set('accessToken')} autoComplete="new-password" />
        </Field>
        <Field label={`Meta App Secret${d.hasAppSecret ? tr(' (сохранён)') : ''}`} hint={tr('Нужен для проверки подписи webhook')}>
          <Input type="password" value={form.appSecret} onChange={set('appSecret')} autoComplete="new-password" />
        </Field>
        <Field label={`Webhook Verify Token${d.verifyTokenHint ? tr(' (сохранён)') : ''}`}>
          <div className="flex gap-2">
            <Input type="password" value={form.verifyToken} onChange={set('verifyToken')} autoComplete="new-password" />
            <Button type="button" variant="secondary" loading={generate.isPending} onClick={() => generate.mutate()}>
              {tr('Сгенерировать')}
            </Button>
          </div>
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save.mutate(undefined)} loading={save.isPending && !save.variables} disabled={!dirty}>
            {tr('Сохранить')}
          </Button>
          <Button variant="secondary" onClick={() => test.mutate()} loading={test.isPending} disabled={!d.hasAccessToken && !d.phoneNumberId}>
            <PlugZap />
            {tr('Проверить подключение')}
          </Button>
          <Button variant="danger-soft" onClick={() => setConfirmOff(true)} disabled={!d.enabled}>
            <Unplug />
            {tr('Отключить')}
          </Button>
        </div>
        {d.lastError && !testError && (
          <Note tone="danger">
            {tr('Последняя ошибка Meta:')} {d.lastError}
          </Note>
        )}
        {testError && <Note tone="danger">{testError}</Note>}
        {result && (
          <div className="grid gap-2 rounded-xl border border-line p-3" aria-live="polite">
            <p className="text-sm font-semibold">
              {result.connected ? tr('Подключено') : tr('Не подключено')}
              {result.verifiedName ? `: ${result.verifiedName}` : ''}
              {result.phoneNumber ? ` · ${result.phoneNumber}` : ''}
              {result.qualityRating ? tr(' · качество {0}', result.qualityRating) : ''}
            </p>
            <ul className="grid gap-1.5" aria-label={tr('Результаты проверки')}>
              {result.checks.map((c) => (
                <li key={c.name} className="flex items-start gap-2 text-sm">
                  {c.ok ? (
                    <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label={tr('Успешно')} />
                  ) : (
                    <CircleX className="mt-0.5 size-4 shrink-0 text-danger" aria-label={tr('Проблема')} />
                  )}
                  <span>
                    <span className="font-medium">{c.name}</span>
                    {c.detail && <span className="text-fg-subtle"> — {c.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card className="p-4 sm:p-5 grid gap-3">
        <h2 className="font-semibold">{tr('Настройка webhook')}</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-fg-subtle">
          <li>{tr('В Meta for Developers вставьте URL ниже и Verify Token.')}</li>
          <li>{tr('Подпишитесь на поля «messages» и статусы сообщений.')}</li>
          <li>{tr('Нажмите «Проверить подключение» и включите интеграцию.')}</li>
        </ol>
        <div className="flex gap-2">
          <Input value={d.webhookUrl} readOnly aria-label="Webhook URL" />
          <Button
            variant="secondary"
            aria-label={tr('Копировать URL webhook')}
            onClick={() => {
              void navigator.clipboard?.writeText(d.webhookUrl).then(
                () => toast.success(tr('URL скопирован')),
                () => toast.error(tr('Не удалось скопировать')),
              );
            }}
          >
            <Copy />
          </Button>
        </div>
        <a
          className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline dark:text-brand-300"
          href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
          target="_blank"
          rel="noreferrer"
        >
          {tr('Официальная инструкция Meta')} <ExternalLink className="size-3" />
        </a>
        <p className="flex items-center gap-2 text-sm text-fg-subtle">
          <ShieldCheck className="size-4" aria-hidden />
          {tr('Webhook проверяет подпись Meta до сохранения события.')}
        </p>
      </Card>

      <ConfirmDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        title={tr('Отключить WhatsApp?')}
        description={tr('Сообщения клиентам перестанут отправляться. Уже полученные переписки сохранятся. Включить обратно можно в любой момент.')}
        confirmText={tr('Отключить')}
        tone="danger"
        loading={disable.isPending}
        onConfirm={() => disable.mutate()}
      />
    </>
  );
}
