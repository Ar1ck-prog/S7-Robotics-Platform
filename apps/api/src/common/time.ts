/** Center time zone (Kazakhstan, UTC+5 since 2024). Schedules and reminders are computed in it. */
export const CENTER_TZ = 'Asia/Almaty';

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

function parts(at: Date, tz: string) {
  const p = fmt(tz).formatToParts(at);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: get('weekday'),
  };
}

export function tzOffsetMinutes(at: Date, tz = CENTER_TZ): number {
  const p = parts(at, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** "2026-12-07" + "16:00" in the center zone → UTC Date. */
export function zonedToUtc(date: string, time: string, tz = CENTER_TZ): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offset = tzOffsetMinutes(new Date(guess), tz);
  return new Date(guess - offset * 60000);
}

const pad = (n: number) => String(n).padStart(2, '0');

export function localDate(at: Date, tz = CENTER_TZ): string {
  const p = parts(at, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function localTime(at: Date, tz = CENTER_TZ): string {
  const p = parts(at, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(...((from.split('-').map(Number) as [number, number, number]).map((v, i) => (i === 1 ? v - 1 : v)) as [number, number, number]));
  const b = Date.UTC(...((to.split('-').map(Number) as [number, number, number]).map((v, i) => (i === 1 ? v - 1 : v)) as [number, number, number]));
  return Math.round((b - a) / 86400000);
}

export function todayLocal(tz = CENTER_TZ) {
  return localDate(new Date(), tz);
}

/** First and last calendar day of the month containing `date` ("YYYY-MM-DD"). */
export function monthBounds(date: string) {
  const [y, m] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}` };
}

/** "HH:mm" in quiet hours window (may cross midnight, e.g. 22:00–08:00). */
export function inQuietHours(at: Date, from: string, to: string, tz = CENTER_TZ) {
  const t = localTime(at, tz);
  return from <= to ? t >= from && t < to : t >= from || t < to;
}

/** Next moment after `at` when quiet hours end. */
export function quietHoursEnd(at: Date, to: string, tz = CENTER_TZ): Date {
  const today = localDate(at, tz);
  let candidate = zonedToUtc(today, to, tz);
  if (candidate <= at) candidate = zonedToUtc(addDays(today, 1), to, tz);
  return candidate;
}
