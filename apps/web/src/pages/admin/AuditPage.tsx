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
  create: 'создал(а)',
  update: 'изменил(а)',
  delete: 'удалил(а)',
  activate: 'активировал(а)',
  terminate: 'расторг(ла)',
  prolong: 'продлил(а)',
  scan: 'загрузил(а) скан',
  cancel: 'отменил(а)',
  restore: 'вернул(а)',
  generate: 'сформировал(а)',
  calculate: 'рассчитал(а)',
  assign: 'назначил(а)',
  enroll: 'зачислил(а) в группу',
  unenroll: 'вывел(а) из группы',
  transfer: 'перевёл(а) в другую группу',
  convert: 'оформил(а) в ученики',
  trial: 'записал(а) на пробное',
  block: 'заблокировал(а)',
  unblock: 'разблокировал(а)',
  save: 'сохранил(а)',
  link_parent: 'привязал(а) родителя',
  unlink_parent: 'отвязал(а) родителя',
  bulk_upload: 'загрузил(а) материалы',
  download_original: 'скачал(а) оригинал',
  retry: 'перезапустил(а) конвертацию',
  release_notify: 'открыл(а) методику ментору',
  suspicious: 'подозрительная активность',
  login_code: 'вошёл(ла) по коду',
  activated_by_code: 'активировал(а) аккаунт по коду',
};

const ENTITY: Record<string, string> = {
  student: 'ученик',
  group: 'группа',
  lesson: 'занятие',
  course: 'курс',
  branch: 'филиал',
  user: 'пользователь',
  contract: 'договор',
  invoice: 'начисление',
  payment_reminder: 'напоминание об оплате',
  payroll: 'зарплата',
  expense: 'расход',
  lead: 'заявка',
  task: 'задача',
  program: 'программа методики',
  methodology_lesson: 'урок методики',
  material: 'материал',
  skill: 'навык',
  settings: 'настройка',
};

const ACTION_OVERRIDE: Record<string, string> = {
  'payment.create': 'принял(а) оплату',
  'payment.delete': 'удалил(а) оплату',
  'recalc.create': 'добавил(а) перерасчёт',
  'invoices.generate': 'сформировал(а) начисления',
  'lesson.generate': 'создал(а) расписание занятий',
  'payscheme.save': 'изменил(а) схему оплаты',
  'auth.login': 'вошёл(ла) в систему',
  'auth.locked': 'вход заблокирован после неверных паролей',
  'auth.registered': 'зарегистрировался(ась)',
  'user.invite': 'отправил(а) приглашение',
  'user.invite_accepted': 'принял(а) приглашение',
  'user.password_changed': 'сменил(а) пароль',
  'user.password_reset': 'сбросил(а) пароль',
  'user.password_reset_link': 'выдал(а) ссылку для сброса пароля',
  'user.password_set': 'задал(а) пароль',
  'user.telegram_linked': 'подключил(а) Telegram',
  'attendance.mark': 'отметил(а) посещаемость',
  'attendance.correct': 'исправил(а) отметку',
  'attendance.absent': 'сообщил(а) родителям о пропуске',
  'feedback.send': 'отправил(а) фидбэк родителям',
  'feedback.sent': 'отправил(а) фидбэк родителям',
  'feedback.resend': 'повторно отправил(а) фидбэк',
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
  'center.name': 'Название центра',
  'ai.enabled': 'ИИ-помощник',
  'center.requisites': 'Реквизиты',
  'admins.maxActive': 'Максимум администраторов',
  'invite.ttlHours': 'Срок приглашения',
  'auth.maxFailedAttempts': 'Неверных паролей до блокировки',
  'auth.lockMinutes': 'Блокировка входа',
  'auth.otpEnabled': 'Вход по коду',
  'auth.registrationEnabled': 'Саморегистрация родителей',
  'methodology.releaseHoursBefore': 'Открытие методики до урока',
  'methodology.maxPagesPerMinute': 'Порог подозрительной активности',
  'methodology.watermarkTemplate': 'Водяной знак',
  'attendance.mentorEditHours': 'Окно правки отметок',
  'attendance.alertConsecutiveAbsences': 'Пропусков подряд до тревоги',
  'payments.defaultDueDay': 'Срок оплаты',
  'payments.reminderDaysBefore': 'Напоминания до срока',
  'payments.remindOnOverdue': 'Напоминание после просрочки',
  'payments.methods': 'Способы оплаты',
  'payments.instructions': 'Как оплатить',
  'recalc.excusedAbsence': 'Перерасчёт: уважительный пропуск',
  'recalc.unexcusedAbsence': 'Перерасчёт: пропуск без причины',
  'recalc.midMonthJoin': 'Перерасчёт: приход в середине месяца',
  'notifications.quietFrom': 'Тихие часы с',
  'notifications.quietTo': 'Тихие часы до',
  'contracts.expiryReminderDays': 'Предупреждение о конце договора',
  'chat.maxAttachmentMb': 'Размер вложений в чате',
  'feedback.templates': 'Шаблоны фидбэка',
  'tasks.dueSoonHours': 'Задача «скоро срок»',
  'expenses.categories': 'Категории расходов',
};

const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Все объекты' },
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
        title="Журнал аудита"
        description="Кто, что и когда менял: деньги, договоры, группы, доступы, методика, настройки. Записи нельзя изменить или удалить."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Сотрудник или действие" className="w-full sm:w-64" />
        <NativeSelect value={entityType} onChange={(e) => setEntityType(e.target.value)} className="w-full sm:w-52" aria-label="Объект">
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </NativeSelect>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="С даты" className="sm:w-40" />
          <span className="text-fg-subtle">—</span>
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="По дату" className="sm:w-40" />
        </div>
      </div>

      {list.isLoading ? (
        <ListSkeleton rows={8} />
      ) : list.isError || !list.data ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <Card>
          <EmptyState icon={<History />} title="Записей нет" description="За выбранный период и с этими фильтрами никто ничего не менял." />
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
        <Avatar name={r.actorName ?? 'Система'} size={34} />
        <div className="min-w-0 flex-1">
          <div className="text-sm text-fg">
            <span className="font-semibold">{r.actorName ?? 'Система'}</span> <span className="text-fg-muted">{describe(r)}</span>{' '}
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
                открыть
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
            aria-label="Подробности"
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
          <div className="mb-1 font-semibold text-fg-muted">Было</div>
          <pre className="whitespace-pre-wrap break-words font-mono text-fg">{fmt(data.before)}</pre>
        </div>
        <div className="rounded-lg bg-success-soft/60 p-2.5">
          <div className="mb-1 font-semibold text-fg-muted">Стало</div>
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
