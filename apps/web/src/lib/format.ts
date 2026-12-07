import { format, formatDistanceToNowStrict, isToday, isTomorrow, isYesterday, parseISO } from 'date-fns';
import { enGB, kk, ru } from 'date-fns/locale';
import { getLang, numberLocale, pluralForm, tr } from '@/lib/i18n';

/** date-fns locale of the interface language */
export const dfLocale = () => ({ ru, kk, en: enGB })[getLang()];

const toDate = (d: string | Date) => (typeof d === 'string' ? parseISO(d) : d);

/** Money is stored in tiyn (1 ₸ = 100 tiyn). */
export function money(tiyn: number | null | undefined, opts: { sign?: boolean } = {}) {
  const v = (tiyn ?? 0) / 100;
  const s = new Intl.NumberFormat(numberLocale(), { maximumFractionDigits: v % 1 === 0 ? 0 : 2 }).format(Math.abs(v));
  const sign = v < 0 ? '−' : opts.sign && v > 0 ? '+' : '';
  return `${sign}${s} ₸`;
}

export const tenge = (tiyn: number) => tiyn / 100;
export const toTiyn = (tenge: number) => Math.round(tenge * 100);

export function date(d: string | Date | null | undefined, pattern = 'd MMMM yyyy') {
  if (!d) return '—';
  return format(toDate(d), pattern, { locale: dfLocale() });
}

export function shortDate(d: string | Date | null | undefined) {
  return date(d, 'd MMM');
}

export function time(d: string | Date | null | undefined) {
  if (!d) return '—';
  return format(toDate(d), 'HH:mm');
}

export function dateTime(d: string | Date | null | undefined) {
  return date(d, 'd MMM yyyy, HH:mm');
}

export function relativeDay(d: string | Date) {
  const v = toDate(d);
  if (isToday(v)) return tr('Сегодня');
  if (isTomorrow(v)) return tr('Завтра');
  if (isYesterday(v)) return tr('Вчера');
  return format(v, 'EEEE, d MMMM', { locale: dfLocale() }).replace(/^./, (c) => c.toUpperCase());
}

export function ago(d: string | Date) {
  return formatDistanceToNowStrict(toDate(d), { locale: dfLocale(), addSuffix: true });
}

export function age(birthDate?: string | null) {
  if (!birthDate) return null;
  const b = parseISO(birthDate);
  const now = new Date();
  let a = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) a--;
  return a;
}

/** Russian forms [1, 2–4, 5+]; translated and picked by the rules of the interface language. */
export function plural(n: number, forms: [string, string, string]) {
  return pluralForm(n, forms);
}

export function yearsLabel(n: number) {
  return `${n} ${plural(n, ['год', 'года', 'лет'])}`;
}

export function phone(p?: string | null) {
  if (!p) return '—';
  const d = p.replace(/\D/g, '');
  if (d.length !== 11) return p;
  return `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
}

export const WEEKDAYS = [tr('Пн'), tr('Вт'), tr('Ср'), tr('Чт'), tr('Пт'), tr('Сб'), tr('Вс')];
export const WEEKDAYS_FULL = [tr('Понедельник'), tr('Вторник'), tr('Среда'), tr('Четверг'), tr('Пятница'), tr('Суббота'), tr('Воскресенье')];
