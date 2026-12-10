/**
 * AI Data Access: who (which AI profile) may read which category of platform data, at which level.
 *
 * There is no write level on purpose. The model never gets a tool that writes, and every tool query runs in a
 * READ ONLY transaction (and, when the database allows it, under a SELECT-only PostgreSQL role).
 *
 * Effective level = min(administrator setting, CEILING[profile][category]). The ceilings are code, not settings:
 * no configuration, prompt or request can give the WhatsApp assistant personal or financial data, or a parent
 * another family's data.
 */

export enum AiProfile {
  /** administrators in the platform (the existing «ИИ-помощник») */
  INTERNAL_ADMIN = 'internal_admin',
  /** mentors: only groups assigned to them */
  MENTOR = 'mentor',
  /** parents: only their own children, after sign-in */
  PARENT = 'parent',
  /** external customers in WhatsApp: public information and de-identified statistics only */
  WHATSAPP = 'whatsapp',
}

export enum DataCategory {
  STUDENTS = 'students',
  PARENTS = 'parents',
  GROUPS = 'groups',
  PROGRAMS = 'programs',
  METHODOLOGY = 'methodology',
  SCHEDULE = 'schedule',
  ATTENDANCE = 'attendance',
  PROGRESS = 'progress',
  MENTORS = 'mentors',
  PRICES = 'prices',
  PAYMENTS = 'payments',
  DEBTS = 'debts',
  CONTRACTS = 'contracts',
  FINANCE = 'finance_analytics',
  INVENTORY = 'inventory',
  LEADS = 'leads',
  TASKS = 'tasks',
  ORG_CONTACTS = 'org_contacts',
  FAQ = 'faq',
}

export enum AccessLevel {
  NO_ACCESS = 'no_access',
  /** de-identified statistics only (counts, sums, rates; small groups suppressed) */
  AGGREGATED = 'aggregated',
  /** records with the limited field set of the category */
  READ_LIMITED = 'read_limited',
  /** records with every field this profile may ever see */
  READ_FULL = 'read_full',
}

export const LEVEL_RANK: Record<AccessLevel, number> = { no_access: 0, aggregated: 1, read_limited: 2, read_full: 3 };
export const minLevel = (a: AccessLevel, b: AccessLevel) => (LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b);
export const atLeast = (have: AccessLevel, need: AccessLevel) => LEVEL_RANK[have] >= LEVEL_RANK[need];

export const CATEGORY_LABELS: Record<DataCategory, string> = {
  students: 'Ученики',
  parents: 'Родители',
  groups: 'Группы',
  programs: 'Программы обучения',
  methodology: 'Методики',
  schedule: 'Расписание',
  attendance: 'Посещаемость',
  progress: 'Прогресс учеников',
  mentors: 'Преподаватели',
  prices: 'Стоимость обучения',
  payments: 'Оплаты',
  debts: 'Задолженности',
  contracts: 'Договоры',
  finance_analytics: 'Финансовая аналитика',
  inventory: 'Склад и оборудование',
  leads: 'Заявки CRM',
  tasks: 'Задачи',
  org_contacts: 'Контакты организации',
  faq: 'FAQ',
};

const N = AccessLevel.NO_ACCESS;
const A = AccessLevel.AGGREGATED;
const L = AccessLevel.READ_LIMITED;
const F = AccessLevel.READ_FULL;
type Row = Record<DataCategory, AccessLevel>;
const row = (
  v: [
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
    AccessLevel,
  ],
): Row => {
  const keys = Object.values(DataCategory);
  return Object.fromEntries(keys.map((k, i) => [k, v[i]])) as Row;
};

//                         stud par grp prog meth sched att prog ment price pay debt contr fin inv lead task org faq
/** Hard maximum per profile. Enforced in AiDataAccessService on every tool call; not configurable. */
export const CEILING: Record<AiProfile, Row> = {
  internal_admin: row([F, F, F, F, F, F, F, F, F, F, F, F, F, F, F, F, F, F, F]),
  // own groups only; no money, no leads; parent names without phones at most
  mentor: row([F, L, F, F, F, F, F, F, L, L, N, N, N, N, L, N, F, F, F]),
  // own children only; no other families, no staff data, no centre finances
  parent: row([F, L, L, L, L, F, F, F, L, L, F, F, L, N, N, N, N, F, F]),
  // public facts and de-identified statistics; nothing about an individual person, no money except public prices
  whatsapp: row([A, N, A, L, N, L, A, N, A, L, N, N, N, N, N, N, N, F, F]),
};

/** Initial settings (conservative): administrators raise them in «Доступ к данным». */
export const DEFAULTS: Record<AiProfile, Row> = {
  internal_admin: row([L, N, F, F, F, F, F, A, L, F, A, L, A, A, L, L, L, F, F]),
  mentor: row([L, N, F, F, F, F, L, L, N, L, N, N, N, N, L, N, L, F, F]),
  parent: row([F, N, L, L, L, F, F, F, L, L, F, F, L, N, N, N, N, F, F]),
  whatsapp: row([N, N, A, L, N, L, N, N, N, L, N, N, N, N, N, N, N, F, F]),
};

export const PROFILE_LABELS: Record<AiProfile, string> = {
  internal_admin: 'Внутренний ИИ администратора',
  mentor: 'ИИ преподавателя',
  parent: 'ИИ в кабинете родителя',
  whatsapp: 'Внешний ИИ в WhatsApp',
};

/** Smallest group a statistic may describe: below it the value is suppressed (k-anonymity for AGGREGATED). */
export const MIN_CELL = 5;
/** Absolute caps, whatever the settings say. */
export const HARD_MAX_RECORDS = 100;
export const HARD_MAX_TOOL_CALLS = 12;
export const MAX_TOOL_RESULT_CHARS = 12_000;
export const TOOL_TIMEOUT_MS = 4_000;
