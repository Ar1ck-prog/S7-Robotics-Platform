/**
 * Every business value (limits, days, percentages, texts) lives here as a *default*
 * and is overridden from the admin "Settings" screen (table `settings`).
 * Code must read values through SettingsService, never hardcode them.
 */
export type RecalcRule = 'credit' | 'none';

export interface CenterRequisites {
  legalName: string;
  bin: string;
  bank: string;
  iban: string;
  kaspiPhone: string;
  address: string;
  phone: string;
}

/** A partner's share of the net profit. `userId` links an admin account; partners without an account have null. */
export interface PartnerShare {
  name: string;
  userId: string | null;
  percent: number;
}

export const SETTINGS_DEFAULTS = {
  /** Max number of active (or invited) admin accounts. Decision 2026-12-07: 7. */
  'admins.maxActive': 7,
  'invite.ttlHours': 72,
  'auth.maxFailedAttempts': 5,
  'auth.lockMinutes': 15,
  /** Login by one-time code (SMS / Telegram). */
  'auth.otpEnabled': true,
  'auth.otpTtlMinutes': 5,
  'auth.otpResendSeconds': 60,
  'auth.otpMaxPerHour': 5,
  'auth.otpMaxAttempts': 5,
  /** Parents can register themselves by phone + code; admins see them as new leads. */
  'auth.registrationEnabled': true,

  /** Methodology of a lesson opens for the mentor N hours before the lesson start. */
  'methodology.releaseHoursBefore': 12,
  /** Page views per minute above which admins get a "suspicious activity" alert. */
  'methodology.maxPagesPerMinute': 40,
  'methodology.watermarkTemplate': '{name} · {phone} · {datetime}',

  /** Mentor may edit attendance for N hours after the lesson; afterwards admins only. */
  'attendance.mentorEditHours': 24,
  /** Consecutive absences that put a child to the "attention" list. */
  'attendance.alertConsecutiveAbsences': 2,

  'payments.defaultDueDay': 10,
  'payments.reminderDaysBefore': [3, 1] as number[],
  'payments.remindOnOverdue': true,
  'payments.methods': ['Наличные', 'Kaspi-перевод', 'Карта', 'Другое'] as string[],
  'payments.instructions': 'Реквизиты и номер для перевода уточните у администрации.',

  'recalc.excusedAbsence': 'credit' as RecalcRule,
  /** Cancellation by the center is always credited; kept as a setting for transparency. */
  'recalc.cancelledByCenter': 'credit' as RecalcRule,
  'recalc.unexcusedAbsence': 'none' as RecalcRule,
  'recalc.midMonthJoin': 'prorate' as 'prorate' | 'none',

  'notifications.quietFrom': '22:00',
  'notifications.quietTo': '08:00',
  'contracts.expiryReminderDays': 14,

  'center.name': 'S7 Robotics',
  'center.requisites': {
    legalName: '',
    bin: '',
    bank: '',
    iban: '',
    kaspiPhone: '',
    address: '',
    phone: '',
  } as CenterRequisites,

  'feedback.templates': [] as string[],
  /** AI assistant: drafts of reports to parents, replies to enquiries, the dashboard briefing. Works only when the server has an API key. */
  'ai.enabled': true,
  /** Who gets which share of the net profit (shown to admins on the dashboard). Filled by `npm run db:center`. */
  'forecast.recurring': [] as { name: string; amount: number; from: string; branchId: string | null }[],
  'partners.shares': [] as PartnerShare[],
  'tasks.dueSoonHours': 24,
  'expenses.categories': ['Аренда', 'Оборудование и наборы', 'Расходники', 'Реклама', 'Коммунальные', 'Налоги', 'Прочее'] as string[],
} as const;

export type SettingsKey = keyof typeof SETTINGS_DEFAULTS;
export type SettingsValue<K extends SettingsKey> = (typeof SETTINGS_DEFAULTS)[K] extends readonly string[]
  ? string[]
  : (typeof SETTINGS_DEFAULTS)[K] extends readonly number[]
    ? number[]
    : (typeof SETTINGS_DEFAULTS)[K] extends number
      ? number
      : (typeof SETTINGS_DEFAULTS)[K] extends boolean
        ? boolean
        : (typeof SETTINGS_DEFAULTS)[K] extends RecalcRule
          ? RecalcRule
          : (typeof SETTINGS_DEFAULTS)[K] extends string
            ? string
            : (typeof SETTINGS_DEFAULTS)[K];

/** Keys a parent may read (shown in the payment banner). */
export const PUBLIC_SETTINGS: SettingsKey[] = ['center.name', 'center.requisites', 'payments.methods', 'payments.instructions'];

/** Lightweight validation of admin edits. */
export function validateSettingValue(key: SettingsKey, value: unknown): string | null {
  const def = SETTINGS_DEFAULTS[key];
  if (key === 'forecast.recurring') {
    if (!Array.isArray(value) || value.some(v => !v || typeof v.name !== 'string' || !v.name.trim() ||
      !Number.isSafeInteger(v.amount) || v.amount <= 0 || typeof v.from !== 'string' ||
      !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(v.from) || (v.branchId !== null && typeof v.branchId !== 'string'))) {
      return 'Проверьте источник, сумму в тиынах, месяц начала и филиал';
    }
    return null;
  }
  if (key === 'partners.shares') return validateShares(value);
  if (Array.isArray(def)) {
    if (!Array.isArray(value)) return 'ожидается список';
    const itemType = typeof def[0];
    if (value.some((v) => typeof v !== itemType)) return `элементы списка должны быть типа ${itemType}`;
    if (itemType === 'number' && value.some((v) => !Number.isFinite(v) || v < 0)) return 'числа должны быть ≥ 0';
    return null;
  }
  if (typeof def === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 'ожидается неотрицательное число';
    if (key === 'admins.maxActive' && (value < 1 || !Number.isInteger(value))) return 'лимит админов — целое число ≥ 1';
    return null;
  }
  if (typeof def === 'boolean') return typeof value === 'boolean' ? null : 'ожидается да/нет';
  if (typeof def === 'string') {
    if (typeof value !== 'string') return 'ожидается строка';
    if (key.startsWith('recalc.')) {
      const allowed = key === 'recalc.midMonthJoin' ? ['prorate', 'none'] : ['credit', 'none'];
      if (!allowed.includes(value)) return `допустимо: ${allowed.join(', ')}`;
      if (key === 'recalc.cancelledByCenter' && value !== 'credit') return 'отмена урока центром всегда компенсируется';
    }
    if (key.startsWith('notifications.quiet') && !/^\d{2}:\d{2}$/.test(value)) return 'формат ЧЧ:ММ';
    return null;
  }
  if (typeof def === 'object') return value && typeof value === 'object' && !Array.isArray(value) ? null : 'ожидается объект';
  return null;
}

function validateShares(value: unknown): string | null {
  if (!Array.isArray(value)) return 'ожидается список';
  for (const v of value as Partial<PartnerShare>[]) {
    if (!v || typeof v !== 'object') return 'ожидается список партнёров';
    if (typeof v.name !== 'string' || !v.name.trim()) return 'у каждого партнёра должно быть имя';
    if (typeof v.percent !== 'number' || !Number.isFinite(v.percent) || v.percent < 0 || v.percent > 100) return 'доля — число от 0 до 100';
    if (v.userId !== null && v.userId !== undefined && typeof v.userId !== 'string') return 'неверная ссылка на пользователя';
  }
  const sum = (value as PartnerShare[]).reduce((a, v) => a + v.percent, 0);
  if (sum > 100.0001) return `сумма долей ${sum}% — больше 100%`;
  return null;
}
