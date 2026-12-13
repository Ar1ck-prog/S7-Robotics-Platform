/**
 * The real S7 Robotics centre: branches, administrators (partners) and their shares of the net profit.
 * Used by the demo seed and by `npm run db:center`, which sets up a production database.
 * Phones are not here: production accounts are invited by phone (see db:center).
 */

export const CENTER_BRANCHES: { name: string; address: string | null }[] = [];

export interface CenterPartner {
  /** «Имя Фамилия», as everywhere in the system */
  fullName: string;
  position: string;
  /** share of the net profit, % */
  percent: number;
  /** has an administrator account */
  admin: boolean;
}

export const CENTER_PARTNERS: CenterPartner[] = [];

/**
 * Courses, their methodology and groups (used by `npm run db:center`, not by the demo seed).
 * A groups work on LEGO WeDo, B groups on LEGO SPIKE. Group branches and schedules are set later in «Группы».
 */
export const CENTER_COURSES: { key: string; name: string; direction: string; level: string; color: string; program: string; lessons: number }[] = [];

/**
 * Mentors by first name and branch (index in CENTER_BRANCHES). Phones are not here: they come from center.local.json
 * «mentors», otherwise a placeholder to replace in Пользователи. `course` makes the mentor the default one of its groups.
 */
export const CENTER_MENTORS: { fullName: string; branch: number; course?: string }[] = [];

export const CENTER_GROUPS: { name: string; course: string }[] = [];
