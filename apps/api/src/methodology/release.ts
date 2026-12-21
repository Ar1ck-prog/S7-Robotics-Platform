import { addDays, isoWeekday, localDate, zonedToUtc } from '../common/time';

/** When a program goes one lesson a week, the next lesson opens on Saturday at this time (centre zone). */
export const WEEKLY_RELEASE_WEEKDAY = 6;
export const WEEKLY_RELEASE_TIME = '08:00';

export interface ReleaseInput {
  startsAt: Date;
  /** the program opens a new lesson every Saturday (programs.weekly_release) */
  weekly: boolean;
  /** start of the group's previous session that was not cancelled */
  prevStartsAt: Date | null;
}

/** Saturday 08:00 of the calendar week (Mon–Sun) that contains `date`. */
const saturdayOf = (date: string) => zonedToUtc(addDays(date, WEEKLY_RELEASE_WEEKDAY - isoWeekday(date)), WEEKLY_RELEASE_TIME);

/**
 * The moment a mentor may open the methodology of a session.
 *  - ordinary program: `hours` before the session;
 *  - weekly program: the Saturday after the previous session (so over a holiday the next lesson is open the whole
 *    time), the first session — the Saturday before its week. Never later than the ordinary rule.
 */
export function methodologyReleaseAt({ startsAt, weekly, prevStartsAt }: ReleaseInput, hours: number): Date {
  const ordinary = new Date(startsAt.getTime() - hours * 3600_000);
  if (!weekly) return ordinary;
  const saturday = saturdayOf(prevStartsAt ? localDate(prevStartsAt) : addDays(localDate(startsAt), -7));
  // the previous session is itself on the weekend: the new lesson must not open before it is held
  if (prevStartsAt && saturday <= prevStartsAt) return ordinary;
  return saturday < ordinary ? saturday : ordinary;
}

/** SQL columns for ReleaseInput; needs `lessons l` and `groups g` in FROM. */
export const RELEASE_COLUMNS = `
  COALESCE((SELECT rp.weekly_release FROM programs rp WHERE rp.id = g.program_id), false) AS "weeklyRelease",
  (SELECT max(pl.starts_at) FROM lessons pl
    WHERE pl.group_id = l.group_id AND pl.deleted_at IS NULL AND pl.status <> 'cancelled' AND pl.starts_at < l.starts_at) AS "prevStartsAt"`;

export interface ReleaseRow {
  startsAt: Date | string;
  weeklyRelease: boolean;
  prevStartsAt: Date | string | null;
}

export const releaseOfRow = (r: ReleaseRow, hours: number) =>
  methodologyReleaseAt({ startsAt: new Date(r.startsAt), weekly: r.weeklyRelease, prevStartsAt: r.prevStartsAt ? new Date(r.prevStartsAt) : null }, hours);
