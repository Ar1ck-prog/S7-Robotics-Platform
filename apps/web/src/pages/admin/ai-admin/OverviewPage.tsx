import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BellRing,
  BookText,
  Check,
  CircleDashed,
  Clock,
  FileEdit,
  Hand,
  Inbox,
  ListChecks,
  MessageCircle,
  MessagesSquare,
  PlugZap,
  Power,
  Send,
  Wallet,
} from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Note, SwitchRow, usd } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { ErrorState, StatTile } from '@/components/ui/data';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Badge, Card, Progress, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { errText, KEY, MODE_LABEL, type KnowledgeItem, type Overview, saveSettings } from '@/lib/ai-admin';
import { ago } from '@/lib/format';
import { tr } from '@/lib/i18n';

export default function OverviewPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [KEY, 'overview'], queryFn: () => api<Overview>('/ai-admin/overview'), refetchInterval: 15_000 });
  const kb = useQuery({ queryKey: [KEY, 'knowledge'], queryFn: () => api<KnowledgeItem[]>('/ai-admin/knowledge') });
  const [confirmAuto, setConfirmAuto] = React.useState(false);
  const toggle = useMutation({
    mutationFn: (patch: { aiEnabled?: boolean; autoSendEnabled?: boolean }) => saveSettings(patch),
    onSuccess: (_s, patch) => {
      void qc.invalidateQueries({ queryKey: [KEY] });
      if (patch.aiEnabled !== undefined) toast.success(patch.aiEnabled ? tr('ИИ включён') : tr('ИИ выключен. Неотправленные черновики отменены.'));
      else toast.success(patch.autoSendEnabled ? tr('Автоотправка включена') : tr('Автоотправка выключена'));
      setConfirmAuto(false);
    },
    onError: (e) => toast.error(errText(e)),
  });

  if (q.isLoading)
    return (
      <div className="grid gap-4" aria-busy>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const o = q.data;
  const published = (kb.data ?? []).filter((i) => i.published).length;
  const waOk = o.whatsapp.configured && o.whatsapp.enabled;
  const aiKeyOk = o.deepseek.hasKey && o.deepseek.enabled;
  const budgetPct = o.dailyBudgetUsd > 0 ? Math.min(100, (o.spentTodayUsd / o.dailyBudgetUsd) * 100) : o.spentTodayUsd > 0 ? 100 : 0;
  const steps = [
    { done: o.whatsapp.configured, label: tr('Подключить WhatsApp Business Cloud API'), to: '/admin/ai-admin/integrations', cta: tr('Интеграции') },
    { done: o.deepseek.hasKey, label: tr('Добавить ключ DeepSeek'), to: '/admin/ai-admin/integrations', cta: tr('Интеграции') },
    {
      done: published > 0,
      label: tr('Наполнить базу знаний: цены, расписание, адрес'),
      to: '/admin/ai-admin/knowledge',
      cta: tr('База знаний'),
      pending: kb.isLoading,
    },
    { done: o.aiEnabled, label: tr('Проверить ответы в тестовом чате и включить ИИ'), to: '/admin/ai-admin/test', cta: tr('Тестовый чат') },
  ];
  const setupDone = steps.every((s) => s.done);

  const counters = [
    { label: tr('Непрочитанные'), v: o.unread, icon: <MessageCircle />, tone: 'brand', to: '?filter=unread' },
    { label: tr('Нужен человек'), v: o.needsHuman, icon: <Hand />, tone: o.needsHuman ? 'danger' : 'neutral', to: '?filter=needs_human' },
    { label: tr('Черновики ИИ'), v: o.drafts, icon: <FileEdit />, tone: o.drafts ? 'warning' : 'neutral', to: '?filter=drafts' },
    { label: tr('Ошибки отправки за сутки'), v: o.failedToday, icon: <AlertTriangle />, tone: o.failedToday ? 'danger' : 'neutral', to: '' },
    { label: tr('Открытые окна 24 ч'), v: o.openWindows, icon: <Clock />, tone: 'success', to: '' },
    { label: tr('События webhook в очереди'), v: o.pendingEvents, icon: <BellRing />, tone: o.pendingEvents ? 'warning' : 'neutral', to: null },
    { label: tr('Заявки за 7 дней'), v: o.leadsWeek, icon: <Inbox />, tone: 'success', to: '/admin/ai-admin/leads' },
    { label: tr('Всего переписок'), v: o.conversations, icon: <MessagesSquare />, tone: 'neutral', to: '' },
  ] as const;

  return (
    <div className="grid gap-5">
      {!setupDone && (
        <Card className="p-4 sm:p-5 grid gap-3">
          <div className="flex items-center gap-2">
            <ListChecks className="size-5 text-brand-500" aria-hidden />
            <h2 className="font-bold">{tr('Настройка ИИ-администратора')}</h2>
          </div>
          <p className="text-sm text-fg-subtle">
            {tr('Пока шаги ниже не выполнены, ИИ не сможет отвечать клиентам. По умолчанию всё выключено, ничего не отправляется само.')}
          </p>
          <ol className="grid gap-2">
            {steps.map((s, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-3 py-2.5">
                <span className={`grid size-6 place-items-center rounded-full ${s.done ? 'bg-success text-white' : 'bg-surface-2 text-fg-subtle'}`} aria-hidden>
                  {s.done ? <Check className="size-3.5" /> : <CircleDashed className="size-3.5" />}
                </span>
                <span className="min-w-0 flex-1 text-sm font-medium">
                  {s.label}
                  <span className="sr-only">{s.done ? tr(' — выполнено') : tr(' — не выполнено')}</span>
                </span>
                {!s.done && (
                  <Button asChild size="sm" variant="soft">
                    <Link to={s.to}>{s.cta}</Link>
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 sm:p-5 grid content-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-fg-subtle">
              <Power className="size-4" aria-hidden />
              {tr('ИИ-администратор')}
            </span>
            <Badge tone={o.aiEnabled ? 'success' : 'neutral'} dot>
              {o.aiEnabled ? tr('Включён') : tr('Выключен')}
            </Badge>
          </div>
          <SwitchRow
            label={o.aiEnabled ? tr('ИИ отвечает клиентам') : tr('ИИ ничего не пишет')}
            description={tr('Главный выключатель. Выключение отменяет неотправленные черновики.')}
            checked={o.aiEnabled}
            disabled={toggle.isPending}
            onChange={(v) => toggle.mutate({ aiEnabled: v })}
          />
        </Card>
        <Card className="p-4 sm:p-5 grid content-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-fg-subtle">
              <Send className="size-4" aria-hidden />
              {tr('Автоотправка')}
            </span>
            <Badge tone={o.autoSendEnabled ? 'warning' : 'neutral'} dot>
              {o.autoSendEnabled ? tr('Включена') : tr('Выключена')}
            </Badge>
          </div>
          <SwitchRow
            label={tr('Отправлять без одобрения')}
            description={tr('Только для переписок в режиме «{0}». Сейчас режим по умолчанию: «{1}».', MODE_LABEL.auto, MODE_LABEL[o.defaultMode])}
            checked={o.autoSendEnabled}
            disabled={toggle.isPending}
            onChange={(v) => (v ? setConfirmAuto(true) : toggle.mutate({ autoSendEnabled: false }))}
          />
        </Card>
        <Card className="p-4 sm:p-5 grid content-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-fg-subtle">
              <MessageCircle className="size-4" aria-hidden />
              WhatsApp
            </span>
            <Badge tone={waOk ? 'success' : o.whatsapp.configured ? 'warning' : 'neutral'} dot>
              {waOk ? tr('Подключён') : o.whatsapp.configured ? tr('Отключён') : tr('Не настроен')}
            </Badge>
          </div>
          <p className="text-sm text-fg-subtle">
            {o.whatsapp.lastCheckedAt ? tr('Проверено {0}', ago(o.whatsapp.lastCheckedAt)) : tr('Подключение ещё не проверялось.')}
          </p>
          {o.whatsapp.lastError && (
            <p className="text-sm text-danger">
              {tr('Последняя ошибка:')} {o.whatsapp.lastError}
            </p>
          )}
          <Button asChild size="sm" variant="secondary" className="justify-self-start">
            <Link to="/admin/ai-admin/integrations">
              <PlugZap />
              {tr('Интеграции')}
            </Link>
          </Button>
        </Card>
        <Card className="p-4 sm:p-5 grid content-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-fg-subtle">
              <BookText className="size-4" aria-hidden />
              DeepSeek
            </span>
            <Badge tone={aiKeyOk ? 'success' : o.deepseek.hasKey ? 'warning' : 'neutral'} dot>
              {aiKeyOk ? tr('Ключ активен') : o.deepseek.hasKey ? tr('Ключ есть, выключен') : tr('Нет ключа')}
            </Badge>
          </div>
          <p className="text-sm text-fg-subtle">{tr('Ключ хранится зашифрованным и никогда не показывается в браузере.')}</p>
          {o.deepseek.lastError && (
            <p className="text-sm text-danger">
              {tr('Последняя ошибка:')} {o.deepseek.lastError}
            </p>
          )}
          <Button asChild size="sm" variant="secondary" className="justify-self-start">
            <Link to="/admin/ai-admin/integrations">{tr('Настроить ключ')}</Link>
          </Button>
        </Card>
      </div>

      <section aria-label={tr('Показатели')} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {counters.map((c) => {
          const tile = <StatTile label={c.label} value={c.v} icon={c.icon} tone={c.tone} className="h-full" />;
          if (c.to === null) return <div key={c.label}>{tile}</div>;
          const to = c.to.startsWith('/') ? c.to : `/admin/ai-admin/conversations${c.to}`;
          return (
            <Link
              key={c.label}
              to={to}
              className="rounded-2xl transition-shadow hover:shadow-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20"
            >
              {tile}
            </Link>
          );
        })}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 sm:p-5 grid gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="size-5 text-brand-500" aria-hidden />
            <h2 className="font-bold">{tr('Расходы на ИИ сегодня')}</h2>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="tabular text-2xl font-extrabold">{usd(o.spentTodayUsd, 4)}</span>
            <span className="text-sm text-fg-subtle">
              {tr('из')} {usd(o.dailyBudgetUsd)} {tr('в сутки')}
            </span>
          </div>
          <Progress value={budgetPct} tone={budgetPct >= 100 ? 'danger' : budgetPct >= 80 ? 'warning' : 'brand'} />
          {budgetPct >= 100 && <Note tone="danger">{tr('Дневной бюджет исчерпан: новые диалоги ИИ передаёт людям. Бюджет меняется в «Поведение ИИ».')}</Note>}
        </Card>
        <Card className="p-4 sm:p-5 grid gap-3">
          <h2 className="font-bold">{tr('Очередь отправки')}</h2>
          {o.queue ? (
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['waiting', tr('Ожидают')],
                  ['active', tr('В работе')],
                  ['delayed', tr('Отложены')],
                  ['failed', tr('С ошибкой')],
                ] as const
              ).map(([k, label]) => (
                <div key={k} className="rounded-xl bg-surface-2 px-3 py-2">
                  <dt className="text-xs text-fg-subtle">{label}</dt>
                  <dd className={`tabular text-xl font-bold ${k === 'failed' && (o.queue?.[k] ?? 0) > 0 ? 'text-danger' : ''}`}>{o.queue?.[k] ?? 0}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <Note tone="warning">{tr('Не удалось получить состояние очереди. Проверьте, что worker запущен.')}</Note>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirmAuto}
        onOpenChange={setConfirmAuto}
        title={tr('Включить автоотправку?')}
        description={tr(
          'В переписках с режимом «Авто» ИИ будет отвечать клиентам сам, без вашего одобрения. Убедитесь, что база знаний проверена в тестовом чате.',
        )}
        confirmText={tr('Включить автоотправку')}
        loading={toggle.isPending}
        onConfirm={() => toggle.mutate({ autoSendEnabled: true })}
      />
    </div>
  );
}
