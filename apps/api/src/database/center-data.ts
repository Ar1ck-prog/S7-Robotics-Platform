/**
 * The real S7 Robotics centre: branches, administrators (partners) and their shares of the net profit.
 * Used by the demo seed and by `npm run db:center`, which sets up a production database.
 * Phones are not here: production accounts are invited by phone (see db:center).
 */

export const CENTER_BRANCHES = [
  { name: 'S7 Robotics · 15 мкр', address: 'г. Актау, 15 мкр., д. 62' },
  { name: 'S7 Robotics · Mangystau 5', address: 'г. Актау, Mangystau 5' },
  { name: 'S7 Robotics · Jaisan School', address: null },
  { name: 'S7 Robotics · Space School', address: null },
] as const;

export interface CenterPartner {
  /** «Имя Фамилия», as everywhere in the system */
  fullName: string;
  position: string;
  /** share of the net profit, % */
  percent: number;
  /** has an administrator account */
  admin: boolean;
}

export const CENTER_PARTNERS: CenterPartner[] = [
  { fullName: 'Батырхан Амантай', position: 'Генеральный директор (CEO)', percent: 25, admin: true },
  { fullName: 'Бегболат Бегберген', position: 'Партнёр, администратор', percent: 20, admin: true },
  { fullName: 'Арлан Мендуллаев', position: 'Партнёр, администратор', percent: 10, admin: true },
  { fullName: 'Мансур Мусиралиев', position: 'Партнёр, администратор', percent: 10, admin: true },
  { fullName: 'Дарий Тулешев', position: 'Партнёр, администратор', percent: 10, admin: true },
  // the owner of this share was not named; rename it in Settings → Партнёры
  { fullName: 'Партнёр (не указан)', position: 'Партнёр', percent: 25, admin: false },
];

/**
 * Courses, their methodology and groups (used by `npm run db:center`, not by the demo seed).
 * A groups work on LEGO WeDo, B groups on LEGO SPIKE. Group branches and schedules are set later in «Группы».
 */
export const CENTER_COURSES = [
  {
    key: 'A',
    name: 'LEGO A · WeDo',
    direction: 'LEGO',
    level: 'A',
    color: '#22A06B',
    program: 'LEGO WeDo',
    // empty lessons «Урок 1…96» are created; topics and presentations are filled in «Методика»
    lessons: 96,
  },
  { key: 'B', name: 'LEGO B · SPIKE', direction: 'LEGO', level: 'B', color: '#1E9BE6', program: 'LEGO SPIKE', lessons: 0 },
] as const;

/**
 * Mentors by first name and branch (index in CENTER_BRANCHES). Phones are not here: they come from center.local.json
 * «mentors», otherwise a placeholder to replace in Пользователи. `course` makes the mentor the default one of its groups.
 */
export const CENTER_MENTORS: readonly { fullName: string; branch: number; course?: 'A' | 'B' }[] = [
  { fullName: 'Аружан', branch: 0, course: 'A' },
  { fullName: 'Расул', branch: 0, course: 'B' },
  { fullName: 'Жұмагүл', branch: 2 },
  { fullName: 'Асель', branch: 3 },
  { fullName: 'Маржан', branch: 1 },
];

export const CENTER_GROUPS = [
  { name: 'A1 · WeDo', course: 'A' },
  { name: 'A2 · WeDo', course: 'A' },
  { name: 'B1 · SPIKE', course: 'B' },
  { name: 'B2 · SPIKE', course: 'B' },
  { name: 'B3 · SPIKE', course: 'B' },
  { name: 'B4 · SPIKE', course: 'B' },
] as const;
