import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Building2, Calculator, GraduationCap, Handshake, Plus, RotateCcw, ShieldCheck, Sparkles, Wallet, X } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ErrorState, PageHeader } from '@/components/ui/data';
import { Field, Input, NativeSelect, Switch, Textarea } from '@/components/ui/form';
import { Card, CardBody, CardHeader, Skeleton } from '@/components/ui/surface';
import { useAi } from '@/lib/ai';
import { api, ApiError, type Page } from '@/lib/api';
import type { User } from '@/lib/types';
import { cn } from '@/lib/utils';

type Settings = Record<string, unknown>;
type Requisites = { legalName: string; bin: string; bank: string; iban: string; kaspiPhone: string; address: string; phone: string };

const SECTIONS = [
  { id: 'center', label: 'Центр и реквизиты', icon: Building2 },
  { id: 'partners', label: 'Партнёры и доли', icon: Handshake },
  { id: 'payments', label: 'Оплата', icon: Wallet },
  { id: 'recalc', label: 'Перерасчёты', icon: Calculator },
  { id: 'lessons', label: 'Занятия и методика', icon: GraduationCap },
  { id: 'access', label: 'Вход и доступ', icon: ShieldCheck },
  { id: 'ai', label: 'ИИ-помощник', icon: Sparkles },
  { id: 'notify', label: 'Уведомления и прочее', icon: BellRing },
] as const;

/** Every business value of the centre (limits, days, texts) in one place. Only changed keys are sent; each change is audited. */
export default function SettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('/settings') });
  const [draft, setDraft] = React.useState<Settings>({});
  const [saving, setSaving] = React.useState(false);
  const ai = useAi();
  React.useEffect(() => {
    if (q.data) setDraft(q.data);
  }, [q.data]);

  const changed = React.useMemo(
    () => (q.data ? Object.keys(draft).filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(q.data![k])) : []),
    [draft, q.data],
  );
  const set = (key: string) => (value: unknown) => setDraft((d) => ({ ...d, [key]: value }));
  const v = <T,>(key: string) => draft[key] as T;

  const save = async () => {
    setSaving(true);
    try {
      const patch = Object.fromEntries(changed.map((k) => [k, draft[k]]));
      const next = await api<Settings>('/settings', { method: 'PATCH', body: patch });
      qc.setQueryData(['settings'], next);
      void qc.invalidateQueries({ queryKey: ['settings', 'public'] });
      void qc.invalidateQueries({ queryKey: ['ai-status'] });
      toast.success(changed.length === 1 ? 'Настройка сохранена' : `Сохранено настроек: ${changed.length}`);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Не получилось сохранить';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (q.isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!Object.keys(draft).length) return null;

  const req = v<Requisites>('center.requisites');
  const setReq = (patch: Partial<Requisites>) => set('center.requisites')({ ...req, ...patch });

  return (
    <div>
      <PageHeader title="Настройки" description="Правила центра. Изменения сразу применяются для всех и попадают в журнал аудита." />
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav className="hidden lg:block" aria-label="Разделы настроек">
          <ul className="sticky top-24 grid gap-1">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold text-fg-muted hover:bg-surface-2 hover:text-fg"
                >
                  <s.icon className="size-4" /> {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="grid min-w-0 gap-5">
          <Section id="center" title="Центр и реквизиты" description="Подставляются в договоры и показываются родителям в разделе оплаты." icon={<Building2 />}>
            <Field label="Название центра" className="sm:col-span-2">
              <Input value={v<string>('center.name')} onChange={(e) => set('center.name')(e.target.value)} />
            </Field>
            <Field label="Юридическое название">
              <Input value={req.legalName} onChange={(e) => setReq({ legalName: e.target.value })} />
            </Field>
            <Field label="БИН">
              <Input inputMode="numeric" value={req.bin} onChange={(e) => setReq({ bin: e.target.value })} />
            </Field>
            <Field label="Банк">
              <Input value={req.bank} onChange={(e) => setReq({ bank: e.target.value })} />
            </Field>
            <Field label="IBAN">
              <Input value={req.iban} onChange={(e) => setReq({ iban: e.target.value })} />
            </Field>
            <Field label="Номер для Kaspi-перевода">
              <Input inputMode="tel" value={req.kaspiPhone} onChange={(e) => setReq({ kaspiPhone: e.target.value })} />
            </Field>
            <Field label="Телефон центра">
              <Input inputMode="tel" value={req.phone} onChange={(e) => setReq({ phone: e.target.value })} />
            </Field>
            <Field label="Адрес" className="sm:col-span-2">
              <Input value={req.address} onChange={(e) => setReq({ address: e.target.value })} />
            </Field>
          </Section>

          <Section
            id="partners"
            title="Партнёры и доли"
            description="Доля каждого партнёра от чистой прибыли центра. На дашборде видно, сколько это в деньгах за месяц."
            icon={<Handshake />}
          >
            <PartnersEditor value={v<PartnerShare[]>('partners.shares') ?? []} onChange={set('partners.shares')} />
          </Section>

          <Section id="payments" title="Оплата" description="Срок оплаты, напоминания и как платить." icon={<Wallet />}>
            <Num label="Оплатить до (число месяца)" value={v('payments.defaultDueDay')} onChange={set('payments.defaultDueDay')} min={1} max={28} />
            <Field label="Напоминать за … дней до срока" hint="Через запятую, например 3, 1">
              <NumList value={v<number[]>('payments.reminderDaysBefore')} onChange={set('payments.reminderDaysBefore')} />
            </Field>
            <Toggle
              label="Напоминать на следующий день после просрочки"
              checked={v<boolean>('payments.remindOnOverdue')}
              onChange={set('payments.remindOnOverdue')}
            />
            <Num label="Предупреждать о конце договора за … дней" value={v('contracts.expiryReminderDays')} onChange={set('contracts.expiryReminderDays')} />
            <Field label="Способы оплаты" className="sm:col-span-2">
              <Chips value={v<string[]>('payments.methods')} onChange={set('payments.methods')} placeholder="Новый способ" />
            </Field>
            <Field label="Как оплатить (видят родители)" className="sm:col-span-2">
              <Textarea rows={3} value={v<string>('payments.instructions')} onChange={(e) => set('payments.instructions')(e.target.value)} />
            </Field>
          </Section>

          <Section
            id="recalc"
            title="Перерасчёты"
            description="Что вычитается из следующего начисления. Считается 1-го числа за прошлый месяц."
            icon={<Calculator />}
          >
            <Rule label="Пропуск по уважительной причине" value={v('recalc.excusedAbsence')} onChange={set('recalc.excusedAbsence')} />
            <Rule label="Пропуск без уважительной причины" value={v('recalc.unexcusedAbsence')} onChange={set('recalc.unexcusedAbsence')} />
            <Rule label="Занятие отменил центр" value={v('recalc.cancelledByCenter')} onChange={set('recalc.cancelledByCenter')} locked />
            <Field label="Пришёл в середине месяца">
              <NativeSelect value={v<string>('recalc.midMonthJoin')} onChange={(e) => set('recalc.midMonthJoin')(e.target.value)}>
                <option value="prorate">Платит только за оставшиеся занятия</option>
                <option value="none">Платит за весь месяц</option>
              </NativeSelect>
            </Field>
          </Section>

          <Section id="lessons" title="Занятия и методика" icon={<GraduationCap />}>
            <Num
              label="Методика открывается за … часов до урока"
              value={v('methodology.releaseHoursBefore')}
              onChange={set('methodology.releaseHoursBefore')}
            />
            <Num
              label="Подозрительно: страниц методики в минуту больше"
              value={v('methodology.maxPagesPerMinute')}
              onChange={set('methodology.maxPagesPerMinute')}
              hint="Админы получат уведомление"
            />
            <Field label="Водяной знак на материалах" hint="{name}, {phone}, {datetime}" className="sm:col-span-2">
              <Input value={v<string>('methodology.watermarkTemplate')} onChange={(e) => set('methodology.watermarkTemplate')(e.target.value)} />
            </Field>
            <Num label="Ментор может менять отметки … часов после урока" value={v('attendance.mentorEditHours')} onChange={set('attendance.mentorEditHours')} />
            <Num
              label="Пропусков подряд для «Требует внимания»"
              value={v('attendance.alertConsecutiveAbsences')}
              onChange={set('attendance.alertConsecutiveAbsences')}
              min={1}
            />
            <Num label="Задача «скоро срок» за … часов" value={v('tasks.dueSoonHours')} onChange={set('tasks.dueSoonHours')} />
            <Field label="Шаблоны фидбэка для менторов" className="sm:col-span-2" hint="Ментор вставляет их одной кнопкой">
              <TextList value={v<string[]>('feedback.templates')} onChange={set('feedback.templates')} />
            </Field>
          </Section>

          <Section id="access" title="Вход и доступ" icon={<ShieldCheck />}>
            <Num label="Максимум администраторов" value={v('admins.maxActive')} onChange={set('admins.maxActive')} min={1} />
            <Num label="Ссылка-приглашение действует … часов" value={v('invite.ttlHours')} onChange={set('invite.ttlHours')} min={1} />
            <Num label="Неверных паролей до блокировки" value={v('auth.maxFailedAttempts')} onChange={set('auth.maxFailedAttempts')} min={1} />
            <Num label="Блокировка входа, минут" value={v('auth.lockMinutes')} onChange={set('auth.lockMinutes')} />
            <Toggle
              label="Вход по одноразовому коду"
              hint="Работает, если подключён Telegram-бот или SMS"
              checked={v<boolean>('auth.otpEnabled')}
              onChange={set('auth.otpEnabled')}
            />
            <Toggle
              label="Родители могут зарегистрироваться сами"
              hint="Новая регистрация попадает в заявки"
              checked={v<boolean>('auth.registrationEnabled')}
              onChange={set('auth.registrationEnabled')}
            />
            <Num label="Код действует, минут" value={v('auth.otpTtlMinutes')} onChange={set('auth.otpTtlMinutes')} min={1} />
            <Num label="Повторная отправка кода через, секунд" value={v('auth.otpResendSeconds')} onChange={set('auth.otpResendSeconds')} />
            <Num label="Кодов в час на один номер" value={v('auth.otpMaxPerHour')} onChange={set('auth.otpMaxPerHour')} min={1} />
            <Num label="Попыток ввести код" value={v('auth.otpMaxAttempts')} onChange={set('auth.otpMaxAttempts')} min={1} />
          </Section>

          <Section
            id="ai"
            title="ИИ-помощник"
            description="Пишет отчёты родителям из коротких заметок ментора, готовит ответы на заявки и утреннюю сводку. В ИИ уходят только имена (без фамилий), тема урока и общие цифры центра — без телефонов и дат рождения."
            icon={<Sparkles />}
          >
            <Toggle
              label="Включить ИИ-помощника"
              hint={ai.configured ? 'Подключён к Claude' : 'На сервере не задан ключ ANTHROPIC_API_KEY — помощник появится после его добавления'}
              checked={v<boolean>('ai.enabled')}
              onChange={set('ai.enabled')}
            />
          </Section>

          <Section id="notify" title="Уведомления и прочее" icon={<BellRing />}>
            <Field label="Тихие часы с" hint="Telegram и SMS ночью не отправляются, придут утром">
              <Input type="time" value={v<string>('notifications.quietFrom')} onChange={(e) => set('notifications.quietFrom')(e.target.value)} />
            </Field>
            <Field label="до">
              <Input type="time" value={v<string>('notifications.quietTo')} onChange={(e) => set('notifications.quietTo')(e.target.value)} />
            </Field>
            <Num label="Вложения в чате до, МБ" value={v('chat.maxAttachmentMb')} onChange={set('chat.maxAttachmentMb')} min={1} />
            <Field label="Категории расходов" className="sm:col-span-2">
              <Chips value={v<string[]>('expenses.categories')} onChange={set('expenses.categories')} placeholder="Новая категория" />
            </Field>
          </Section>

          {/* sticky inside the content: never covers the sidebar or the phone's bottom menu */}
          {changed.length > 0 && (
            <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 animate-rise lg:bottom-6">
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur">
                <span className="text-sm font-semibold text-fg">Изменено: {changed.length}</span>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setDraft(q.data!)} disabled={saving}>
                    <RotateCcw /> Отменить
                  </Button>
                  <Button onClick={save} loading={saving}>
                    Сохранить
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type PartnerShare = { name: string; userId: string | null; percent: number };

/** Rows of «who · account · %», with the running total; the server refuses more than 100%. */
function PartnersEditor({ value, onChange }: { value: PartnerShare[]; onChange: (v: PartnerShare[]) => void }) {
  const admins = useQuery({
    queryKey: ['users', { role: 'ADMIN' }],
    queryFn: () => api<Page<User>>('/users', { query: { role: 'ADMIN', pageSize: 50 } }),
    staleTime: 60_000,
  });
  const total = value.reduce((s, p) => s + (Number(p.percent) || 0), 0);
  const patch = (i: number, p: Partial<PartnerShare>) => onChange(value.map((row, j) => (j === i ? { ...row, ...p } : row)));
  return (
    <div className="grid gap-3 sm:col-span-2">
      {value.map((row, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_6rem_auto]">
          <Field label={i === 0 ? 'Партнёр' : undefined}>
            <Input value={row.name} onChange={(e) => patch(i, { name: e.target.value })} placeholder="Имя Фамилия" aria-label="Партнёр" />
          </Field>
          <Field label={i === 0 ? 'Аккаунт' : undefined} className="col-span-3 row-start-2 sm:col-span-1 sm:row-start-auto">
            <NativeSelect
              value={row.userId ?? ''}
              aria-label="Аккаунт администратора"
              onChange={(e) => {
                const u = admins.data?.items.find((a) => a.id === e.target.value);
                patch(i, { userId: u?.id ?? null, ...(u && !row.name.trim() ? { name: u.fullName } : {}) });
              }}
            >
              <option value="">Без аккаунта</option>
              {admins.data?.items.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={i === 0 ? 'Доля, %' : undefined}>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              step={0.5}
              value={String(row.percent)}
              onChange={(e) => patch(i, { percent: Number(e.target.value) })}
              aria-label="Доля, %"
            />
          </Field>
          <Button variant="ghost" size="icon" aria-label={`Убрать ${row.name || 'партнёра'}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="secondary" size="sm" onClick={() => onChange([...value, { name: '', userId: null, percent: 0 }])}>
          <Plus /> Добавить партнёра
        </Button>
        <span className={cn('tabular text-sm font-semibold', total > 100 ? 'text-danger' : total === 100 ? 'text-success' : 'text-fg-muted')} role="status">
          Итого {total}%{total > 100 ? ' — больше 100%' : total < 100 ? ` · свободно ${100 - total}%` : ''}
        </span>
      </div>
    </div>
  );
}

function Section({
  id,
  title,
  description,
  icon,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card id={id} className="scroll-mt-24">
      <CardHeader title={title} description={description} icon={icon} />
      <CardBody className="grid gap-4 pt-4 sm:grid-cols-2">{children}</CardBody>
    </Card>
  );
}

function Num({
  label,
  hint,
  value,
  onChange,
  min = 0,
  max,
}: {
  label: string;
  hint?: string;
  value: unknown;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  const [text, setText] = React.useState(String(value ?? ''));
  React.useEffect(() => setText(String(value ?? '')), [value]);
  return (
    <Field label={label} hint={hint}>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n) && n >= min && (max === undefined || n <= max)) onChange(n);
        }}
      />
    </Field>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = React.useId();
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-line px-4 py-3">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-semibold text-fg">{label}</span>
        {hint && <span className="mt-0.5 block text-[13px] text-fg-subtle">{hint}</span>}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function Rule({ label, value, onChange, locked }: { label: string; value: unknown; onChange: (v: string) => void; locked?: boolean }) {
  return (
    <Field label={label} hint={locked ? 'Всегда возвращается — так честно перед родителями' : undefined}>
      <NativeSelect value={String(value)} onChange={(e) => onChange(e.target.value)} disabled={locked}>
        <option value="credit">Вернуть стоимость занятия</option>
        <option value="none">Не возвращать</option>
      </NativeSelect>
    </Field>
  );
}

function NumList({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const [text, setText] = React.useState(value.join(', '));
  React.useEffect(() => setText(value.join(', ')), [value]);
  return (
    <Input
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const parts = e.target.value
          .split(/[,;\s]+/)
          .filter(Boolean)
          .map(Number);
        if (parts.every((n) => Number.isInteger(n) && n >= 0)) onChange([...new Set(parts)].sort((a, b) => b - a));
      }}
    />
  );
}

function Chips({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = React.useState('');
  const add = () => {
    const t = text.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setText('');
  };
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {value.map((x) => (
          <span key={x} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2/60 py-1 pl-3 pr-1 text-sm">
            {x}
            <button
              type="button"
              onClick={() => onChange(value.filter((y) => y !== x))}
              className="grid size-6 place-items-center rounded-full text-fg-subtle hover:bg-surface hover:text-danger"
              aria-label={`Убрать «${x}»`}
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())}
          placeholder={placeholder}
        />
        <Button type="button" variant="secondary" onClick={add} disabled={!text.trim()}>
          <Plus /> Добавить
        </Button>
      </div>
    </div>
  );
}

function TextList({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid gap-2">
      {value.map((x, i) => (
        <div key={i} className="flex gap-2">
          <Input value={x} onChange={(e) => onChange(value.map((y, j) => (j === i ? e.target.value : y)))} />
          <Button variant="ghost" size="icon" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Удалить шаблон">
            <X />
          </Button>
        </div>
      ))}
      <div>
        <Button variant="secondary" size="sm" onClick={() => onChange([...value, ''])}>
          <Plus /> Шаблон
        </Button>
      </div>
    </div>
  );
}
