import { DiscountKind, type InvoiceBreakdown, type InvoiceLine, PaySchemeType, TariffType } from './finance.entities';

/** "25 000 ₸" from tiyn (whole tenge when there are no tiyn). */
export function fmtMoney(tiyn: number) {
  const t = tiyn / 100;
  const s = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: Number.isInteger(t) ? 0 : 2, maximumFractionDigits: 2 }).format(t);
  return `${s.replace(/ /g, ' ')} ₸`;
}

/** Russian plural: plural(5, 'занятие', 'занятия', 'занятий') → "5 занятий" */
export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  const word = a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
  return `${n} ${word}`;
}

const lessons = (n: number) => plural(n, 'занятие', 'занятия', 'занятий');

export interface TariffLike {
  name: string;
  type: TariffType;
  price: number;
  lessonsPerPeriod: number;
}

export interface DiscountLike {
  name: string;
  kind: DiscountKind;
  value: number;
}

/**
 * Price of one lesson: subscription price / lessons in the period (spec 5.5).
 * When the schedule is not generated yet, the tariff's expected number of lessons is used.
 */
export function lessonPrice(t: TariffLike, lessonsInPeriod: number) {
  if (t.type === TariffType.PER_LESSON) return t.price;
  const n = lessonsInPeriod > 0 ? lessonsInPeriod : Math.max(1, t.lessonsPerPeriod);
  return Math.round(t.price / n / 100) * 100; // whole tenge, parents never see tiyn on a lesson
}

export function discountAmount(d: DiscountLike | null, base: number) {
  if (!d || base <= 0) return 0;
  if (d.kind === DiscountKind.PERCENT) return Math.round((base * Math.min(100, Math.max(0, d.value))) / 10_000) * 100;
  return Math.min(base, Math.max(0, d.value));
}

export interface InvoiceInput {
  tariff: TariffLike;
  discount: DiscountLike | null;
  /** all lessons of the child's group in the month (cancelled ones included — they are credited separately) */
  lessonsInPeriod: number;
  /** lessons on/after the child's start date (equals lessonsInPeriod for a full month) */
  lessonsFromStart: number;
  /** first month and the child started after the 1st */
  joinedMidPeriod: boolean;
  prorate: boolean;
  /** corrections waiting for this invoice (negative = credit) */
  recalcs: { label: string; formula: string; amount: number }[];
}

/** Builds the invoice amount with human-readable lines so parents and admins see how it was counted. */
export function computeInvoice(i: InvoiceInput): { amount: number; breakdown: InvoiceBreakdown } {
  const { tariff: t } = i;
  const n = i.lessonsInPeriod > 0 ? i.lessonsInPeriod : t.lessonsPerPeriod;
  const per = lessonPrice(t, i.lessonsInPeriod);
  const lines: InvoiceLine[] = [];
  let base: number;
  let billed = n;

  if (t.type === TariffType.PER_LESSON) {
    billed = i.joinedMidPeriod ? i.lessonsFromStart : n;
    base = per * billed;
    lines.push({ label: `Занятия: ${billed}`, formula: `${fmtMoney(per)} × ${billed}`, amount: base });
  } else if (i.joinedMidPeriod && i.prorate && i.lessonsFromStart < n) {
    billed = i.lessonsFromStart;
    base = per * billed;
    lines.push({
      label: 'Абонемент с середины месяца',
      formula: `${fmtMoney(t.price)} / ${lessons(n)} = ${fmtMoney(per)} за занятие × ${billed}`,
      amount: base,
    });
  } else {
    base = t.price;
    lines.push({ label: `Абонемент «${t.name}»`, formula: `${lessons(n)} в месяце, ${fmtMoney(per)} за занятие`, amount: base });
  }

  const disc = discountAmount(i.discount, base);
  if (disc) {
    const d = i.discount!;
    lines.push({
      label: `Скидка «${d.name}»`,
      formula: d.kind === DiscountKind.PERCENT ? `${d.value}% от ${fmtMoney(base)}` : undefined,
      amount: -disc,
    });
  }
  const recalcTotal = i.recalcs.reduce((s, r) => s + r.amount, 0);
  for (const r of i.recalcs) lines.push({ label: r.label, formula: r.formula, amount: r.amount });
  const amount = Math.max(0, base - disc + recalcTotal);
  return {
    amount,
    breakdown: {
      tariffName: t.name,
      tariffType: t.type,
      tariffPrice: t.price,
      lessonsInPeriod: n,
      lessonsBilled: billed,
      pricePerLesson: per,
      base,
      discount: disc ? { name: i.discount!.name, amount: disc } : null,
      recalcTotal,
      lines,
    },
  };
}

/** Invoice status from the amount and what is paid; overdue when unpaid after the due date. */
export function invoiceStatus(amount: number, paid: number, dueDate: string, today: string): 'unpaid' | 'partial' | 'paid' | 'overdue' {
  if (paid >= amount) return 'paid';
  if (dueDate < today) return 'overdue';
  return paid > 0 ? 'partial' : 'unpaid';
}

export interface PayrollInput {
  type: PaySchemeType;
  rate: number;
  lessons: number;
  students: number;
  revenue: number;
}

/** Mentor pay for a month from the facts (held lessons, children present, group revenue). */
export function computePayroll(p: PayrollInput): { base: number; formula: string } {
  switch (p.type) {
    case PaySchemeType.PER_LESSON:
      return { base: p.rate * p.lessons, formula: `${fmtMoney(p.rate)} × ${lessons(p.lessons)}` };
    case PaySchemeType.PER_STUDENT:
      return { base: p.rate * p.students, formula: `${fmtMoney(p.rate)} × ${plural(p.students, 'посещение', 'посещения', 'посещений')}` };
    case PaySchemeType.SALARY:
      return { base: p.rate, formula: 'Оклад' };
    case PaySchemeType.PERCENT:
      return { base: Math.round((p.revenue * p.rate) / 10_000), formula: `${p.rate / 100}% от ${fmtMoney(p.revenue)} начислений групп` };
  }
}

/** YYYY-MM-01 → { from, to } (inclusive dates) */
export function monthBounds(period: string) {
  const [y, m] = period.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}`, days: last };
}

export function shiftMonth(period: string, delta: number) {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function dueDateFor(period: string, day: number) {
  const { days } = monthBounds(period);
  return `${period.slice(0, 8)}${String(Math.min(Math.max(1, day), days)).padStart(2, '0')}`;
}
