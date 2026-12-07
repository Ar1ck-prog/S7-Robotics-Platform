import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, History } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { EmptyState, ErrorState, ListSkeleton, PageHeader, Pagination } from '@/components/ui/data';
import { Input, NativeSelect, SearchInput } from '@/components/ui/form';
import { Avatar, Badge, Card } from '@/components/ui/surface';
import { api, type Page } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

interface AuditRow {
  id: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  data: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
}

const VERB: Record<string, string> = {
  create: tr('создал(а)'),
  update: tr('изменил(а)'),
  delete: tr('удалил(а)'),
  activate: tr('активировал(а)'),
  terminate: tr('расторг(ла)'),
  prolong: tr('продлил(а)'),
  scan: tr('загрузил(а) скан'),
  cancel: tr('отменил(а)'),
  restore: tr('вернул(а)'),
  generate: tr('сформировал(а)'),
  calculate: tr('рассчитал(а)'),
  assign: tr('назначил(а)'),
  enroll: tr('зачислил(а) в группу'),
  unenroll: tr('вывел(а) из группы'),
  transfer: tr('перевёл(а) в другую группу'),
  convert: tr('оформил(а) в ученики'),
  trial: tr('записал(а) на пробное'),
  block: tr('заблокировал(а)'),
  unblock: tr('разблокировал(а)'),
  save: tr('сохранил(а)'),
  link_parent: tr('привязал(а) родителя'),
  unlink_parent: tr('отвязал(а) родителя'),
  bulk_upload: tr('загрузил(а) материалы'),
  download_original: tr('скачал(а) оригинал'),
  retry: tr('перезапустил(а) конвертацию'),
  release_notify: tr('открыл(а) методику ментору'),
  suspicious: tr('подозрительная активность'),
  login_code: tr('вошёл(ла) по коду'),
  activated_by_code: tr('активировал(а) аккаунт по коду'),
};

const ENTITY: Record<string, string> = {
  student: tr('ученик'),
  group: tr('группа'),
  lesson: tr('занятие'),
  course: tr('курс'),
  branch: tr('филиал'),
  user: tr('пользователь'),
  contract: tr('договор'),
  invoice: tr('начисление'),
  payment_reminder: tr('напоминание об оплате'),
  payroll: tr('зарплата'),
  expense: tr('расход'),
  lead: tr('заявка'),
  task: tr('задача'),
  program: tr('программа методики'),
  methodology_lesson: tr('урок методики'),
  material: tr('материал'),
  skill: tr('навык'),
  settings: tr('настройка'),
};

const ACTION_OVERRIDE: Record<string, string> = {
  'payment.create': tr('принял(а) оплату'),
  'payment.delete': tr('удалил(а) оплату'),
  'recalc.create': tr('добавил(а) перерасчёт'),
  'invoices.generate': tr('сформировал(а) начисления'),
  'lesson.generate': tr('создал(а) расписание занятий'),
  'payscheme.save': tr('изменил(а) схему оплаты'),
  'auth.login': tr('вошёл(ла) в систему'),
  'auth.locked': tr('вход заблокирован после неверных паролей'),
  'auth.registered': tr('зарегистрировался(ась)'),
  'user.invite': tr('отправил(а) приглашение'),
  'user.invite_accepted': tr('принял(а) приглашение'),
  'user.password_changed': tr('сменил(а) пароль'),
  'user.password_reset': tr('сбросил(а) пароль'),
  'user.password_reset_link': tr('выдал(а) ссылку для сброса пароля'),
  'user.password_set': tr('задал(а) пароль'),
  'user.telegram_linked': tr('подключил(а) Telegram'),
  'attendance.mark': tr('отметил(а) посещаемость'),
  'attendance.correct': tr('исправил(а) отметку'),
  'attendance.absent': tr('сообщил(а) родителям о пропуске'),
  'feedback.send': tr('отправил(а) фидбэк родителям'),
  'feedback.sent': tr('отправил(а) фидбэк родителям'),
  'feedback.resend': tr('повторно отправил(а) фидбэк'),
};

/** Auth events are about the person themself — no object badge. */
const SELF_ACTIONS = new Set([
  'auth.login',
  'auth.login_code',
  'auth.activated_by_code',
  'auth.locked',
  'auth.registered',
  'user.invite_accepted',
  'user.password_changed',
  'user.password_set',
  'user.telegram_linked',
]);

const SETTING_LABEL: Record<string, string> = {
  'center.name': tr('Название центра'),
  'ai.enabled': tr('ИИ-помощник'),
  'center.requisites': tr('Реквизиты'),
  'admins.maxActive': tr('Максимум администраторов'),
  'invite.ttlHours': tr('Срок приглашения'),
  'auth.maxFailedAttempts': tr('Неверных паролей до блокировки'),
  'auth.lockMinutes': tr('Блокировка входа'),
  'auth.otpEnabled': tr('Вход по коду'),
  'auth.registrationEnabled': tr('Саморегистрация родителей'),
  'methodology.releaseHoursBefore': tr('Открытие методики до урока'),
  'methodology.maxPagesPerMinute': tr('Порог подозрительной активности'),
  'methodology.watermarkTemplate': tr('Водяной знак'),
  'attendance.mentorEditHours': tr('Окно правки отметок'),
  'attendance.alertConsecutiveAbsences': tr('Пропусков подряд до тревоги'),
  'payments.defaultDueDay': tr('Срок оплаты'),
  'payments.reminderDaysBefore': tr('Напоминания до срока'),
  'payments.remindOnOverdue': tr('Напоминание после просрочки'),
  'payments.methods': tr('Способы оплаты'),
  'payments.instructions': tr('Как оплатить'),
  'recalc.excusedAbsence': tr('Перерасчёт: уважительный пропуск'),
  'recalc.unexcusedAbsence': tr('Перерасчёт: пропуск без причины'),
  'recalc.midMonthJoin': tr('Перерасчёт: приход в середине месяца'),
  'notifications.quietFrom': tr('Тихие часы с'),
  'notifications.quietTo': tr('Тихие часы до'),
  'contracts.expiryReminderDays': tr('Предупреждение о конце договора'),
  'chat.maxAttachmentMb': tr('Размер вложений в чате'),
  'feedback.templates': tr('Шаблоны фидбэка'),
  'tasks.dueSoonHours': tr('Задача «скоро срок»'),
  'expenses.categories': tr('Категории расходов'),
};

const FILTERS: { value: string; label: string }[] = [
  { value: '', label: tr('Все объекты') },
  ...Object.entries(ENTITY).map(([value, label]) => ({ value, label: label[0].toUpperCase() + label.slice(1) })),
];

function describe(r: AuditRow) {
  if (ACTION_OVERRIDE[r.action]) return ACTION_OVERRIDE[r.action];
  const verb = r.action.split('.').pop() ?? r.action;
  return VERB[verb] ?? r.action;
}

function entityLink(r: AuditRow): string | null {
  const id = r.entityId;
  if (!id) return null;
  switch (r.entityType) {
    case 'student':
      return `/admin/students/${id}`;
    case 'group':
      return `/admin/groups/${id}`;
    case 'lesson':
      return `/admin/lessons/${id}`;
    case 'contract':
      return `/admin/contracts?contract=${id}`;
    case 'invoice':
      return `/admin/finance?invoice=${id}`;
    case 'task':
      return `/admin/tasks?task=${id}`;
    case 'program':
      return `/admin/methodology/${id}`;
    case 'methodology_lesson':
      return `/admin/methodology/lessons/${id}`;
    case 'lead':
      return '/admin/leads';
    case 'settings':
      return '/admin/settings';
    default:
      return null;
  }
}

/** Short human title of the changed object, taken from the audit payload when it has one. */
function objectTitle(r: AuditRow) {
  const d = r.data ?? {};
  for (const k of ['number', 'name', 'fullName', 'title', 'studentName', 'period']) if (typeof d[k] === 'string' && d[k]) return d[k] as string;
  if (r.entityType === 'settings') return r.entityId ? (SETTING_LABEL[r.entityId] ?? r.entityId) : '';
  return null;
}

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('sv-SE');
};

/** Who changed what and when: money, attendance, prices, access, methodology. Read-only. */
export default function AuditPage() {
  const [q, setQ] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [entityType, setEntityType] = React.useState('');
  const [from, setFrom] = React.useState(day(-30));
  const [to, setTo] = React.useState(day(0));
  const [page, setPage] = React.useState(1);
  React.useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  React.useEffect(() => setPage(1), [search, entityType, from, to]);

  const list = useQuery({
    queryKey: ['audit', { search, entityType, from, to, page }],
    queryFn: () =>
      api<Page<AuditRow>>('/audit', {
        query: {
          q: search || undefined,
          entityType: entityType || undefined,
          from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
          to: to ? new Date(new Date(`${to}T00:00:00`).getTime() + 86_400_000).toISOString() : undefined,
          page,
          pageSize: 30,
        },
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title={tr('Журнал аудита')}
        description={tr('Кто, что и когда менял: деньги, договоры, группы, доступы, методика, настройки. Записи нельзя изменить или удалить.')}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Сотрудник или действие')} className="w-full sm:w-64" />
        <NativeSelect value={entityType} onChange={(e) => setEntityType(e.target.value)} className="w-full sm:w-52" aria-label={tr('Объект')}>
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </NativeSelect>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label={tr('С даты')} className="sm:w-40" />
          <span className="text-fg-subtle">—</span>
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label={tr('По дату')} className="sm:w-40" />
        </div>
      </div>

      {list.isLoading ? (
        <ListSkeleton rows={8} />
      ) : list.isError || !list.data ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <Card>
          <EmptyState icon={<History />} title={tr('Записей нет')} description={tr('За выбранный период и с этими фильтрами никто ничего не менял.')} />
        </Card>
      ) : (
        <>
          <Card className={cn('divide-y divide-line overflow-hidden transition-opacity', list.isFetching && 'opacity-70')}>
            {list.data.items.map((r) => (
              <Row key={r.id} r={r} />
            ))}
          </Card>
          <div className="mt-4">
            <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
          </div>
        </>
      )}
    </>
  );
}

function Row({ r }: { r: AuditRow }) {
  const [open, setOpen] = React.useState(false);
  const link = entityLink(r);
  const title = objectTitle(r);
  const hasData = !!r.data && Object.keys(r.data).length > 0;
  return (
    <div className="px-4 py-3 sm:px-5">
      <div className="flex items-start gap-3">
        <Avatar name={r.actorName ?? tr('Система')} size={34} />
        <div className="min-w-0 flex-1">
          <div className="text-sm text-fg">
            <span className="font-semibold">{r.actorName ?? tr('Система')}</span> <span className="text-fg-muted">{describe(r)}</span>{' '}
            {!SELF_ACTIONS.has(r.action) && (
              <>
                <Badge size="sm" tone="outline">
                  {ENTITY[r.entityType] ?? r.entityType}
                </Badge>{' '}
              </>
            )}
            {title &&
              (link ? (
                <Link to={link} className="font-semibold hover:text-primary">
                  {title}
                </Link>
              ) : (
                <span className="font-semibold">{title}</span>
              ))}
            {!title && link && (
              <Link to={link} className="text-primary hover:underline">
                {tr('открыть')}
              </Link>
            )}
          </div>
          <div className="mt-0.5 text-xs text-fg-subtle">
            {dateTime(r.createdAt)}
            {r.ip && <span> · IP {r.ip}</span>}
          </div>
        </div>
        {hasData && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg"
            aria-expanded={open}
            aria-label={tr('Подробности')}
          >
            <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
          </button>
        )}
      </div>
      {open && hasData && <Details data={r.data!} />}
    </div>
  );
}

const fmt = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v, null, 1) : String(v));

function Details({ data }: { data: Record<string, unknown> }) {
  // settings changes are stored as { before, after }
  if ('before' in data && 'after' in data) {
    return (
      <div className="ml-[46px] mt-2 grid gap-2 text-xs sm:grid-cols-2">
        <div className="rounded-lg bg-danger-soft/50 p-2.5">
          <div className="mb-1 font-semibold text-fg-muted">{tr('Было')}</div>
          <pre className="whitespace-pre-wrap break-words font-mono text-fg">{fmt(data.before)}</pre>
        </div>
        <div className="rounded-lg bg-success-soft/60 p-2.5">
          <div className="mb-1 font-semibold text-fg-muted">{tr('Стало')}</div>
          <pre className="whitespace-pre-wrap break-words font-mono text-fg">{fmt(data.after)}</pre>
        </div>
      </div>
    );
  }
  return (
    <dl className="ml-[46px] mt-2 grid gap-x-4 gap-y-1 rounded-lg bg-surface-2/60 p-2.5 text-xs sm:grid-cols-[max-content_minmax(0,1fr)]">
      {Object.entries(data).map(([k, v]) => (
        <React.Fragment key={k}>
          <dt className="font-semibold text-fg-muted">{k}</dt>
          <dd className="break-words font-mono text-fg">{fmt(v)}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
