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
