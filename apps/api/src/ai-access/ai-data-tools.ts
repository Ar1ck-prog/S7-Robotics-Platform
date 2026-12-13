import { EntityManager } from 'typeorm';
import { z } from 'zod';
import { todayLocal } from '../common/time';
import { loadBooks, outflowsOf } from '../money-watch/books';
import { describe as describeFinding, detect } from '../money-watch/detectors';
import { AccessLevel, AiProfile, atLeast, DataCategory, MIN_CELL } from './ai-access.model';

/**
 * Typed, read-only data tools for the AI. Each tool:
 * - belongs to one data category and needs at least `minLevel` there;
 * - returns different field sets for AGGREGATED / READ_LIMITED / READ_FULL;
 * - applies the ownership scope it is given (mentor → own groups, parent → own children) inside the SQL itself;
 * - uses parameterised, predefined queries only; there is no free SQL and no write statement anywhere here.
 * The gate (AiDataAccessService) decides the level, the scope and the limit, and runs the tool in a READ ONLY
 * transaction. Tools never see the profile settings or the user's request text.
 */

export interface Scope {
  /** null = not restricted by group (admin, or public/aggregated use) */
  groupIds: string[] | null;
  /** null = not restricted by student */
  studentIds: string[] | null;
  /** parent profile: the signed-in parent */
  parentId: string | null;
  /** mentor profile: the signed-in mentor */
  mentorId: string | null;
}

export interface ToolCtx {
  m: EntityManager;
  profile: AiProfile;
  level: AccessLevel;
  scope: Scope;
  limit: number;
  offset: number;
}

export interface ToolResult {
  data: unknown;
  records: number;
  /** a note for the model, e.g. «данных нет», «показаны первые 20» */
  note?: string;
}

// input values are validated by `input` (zod, strict) in the gate before `run` sees them
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface DataTool<S extends z.ZodTypeAny = z.ZodObject<any>> {
  name: string;
  category: DataCategory;
  minLevel: AccessLevel;
  description: string;
  input: S;
  run(ctx: ToolCtx, input: z.infer<S>): Promise<ToolResult>;
}

const page = {
  limit: z.number().int().min(1).max(100).optional().describe('Сколько записей (по умолчанию 20)'),
  offset: z.number().int().min(0).max(10_000).optional(),
};
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();
const text = (max = 60) => z.string().trim().min(2).max(max);

export const firstName = (full: string | null | undefined) => (full ?? '').trim().split(/\s+/)[0] ?? '';
const tenge = (tiyn: number | string | null) => Math.round(Number(tiyn ?? 0) / 100);
const cell = (n: number) => (n < MIN_CELL ? `<${MIN_CELL}` : n);
const DAYS = ['', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const slots = (s: unknown) =>
  (Array.isArray(s) ? s : [])
    .map((x: { weekday: number; startTime: string; durationMin: number }) => `${DAYS[x.weekday] ?? '?'} ${x.startTime} (${x.durationMin} мин)`)
    .join(', ') || 'не задано';
const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

/** SQL fragment builder: keeps $n numbering and always adds the scope filters. */
class Q {
  params: unknown[] = [];
  where: string[] = [];
  p(v: unknown) {
    this.params.push(v);
    return `$${this.params.length}`;
  }
  add(cond: string) {
    this.where.push(cond);
    return this;
  }
  sql(base: string, tail = '') {
    return `${base} ${this.where.length ? `WHERE ${this.where.join(' AND ')}` : ''} ${tail}`;
  }
}

function scopeStudents(q: Q, sc: Scope, col = 's.id') {
  if (sc.studentIds) q.add(`${col} = ANY(${q.p(sc.studentIds)}::uuid[])`);
}
function scopeGroups(q: Q, sc: Scope, col = 'g.id') {
  if (sc.groupIds) q.add(`${col} = ANY(${q.p(sc.groupIds)}::uuid[])`);
}
const rows = async <T>(ctx: ToolCtx, sql: string, params: unknown[]) => (await ctx.m.query(sql, params)) as T[];
const listResult = (data: unknown[], ctx: ToolCtx): ToolResult => ({
  data,
  records: data.length,
  note: !data.length
    ? 'Данных по запросу нет — не придумывай их.'
    : data.length >= ctx.limit
      ? `Показаны первые ${ctx.limit}; используй offset для продолжения.`
      : undefined,
});

// ─────────────────────────── tools ───────────────────────────

const getStudents: DataTool = {
  name: 'get_students',
  category: DataCategory.STUDENTS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Ученики: поиск по имени, группе, статусу. На уровне статистики — только количество по статусам и группам.',
  input: z.object({ query: text().optional(), groupId: uuid.optional(), status: z.enum(['trial', 'active', 'paused', 'left']).optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('s.deleted_at IS NULL');
    scopeStudents(q, ctx.scope);
    if (i.status) q.add(`s.status = ${q.p(i.status)}`);
    if (i.groupId)
      q.add(
        `EXISTS (SELECT 1 FROM group_enrollments e WHERE e.student_id = s.id AND e.group_id = ${q.p(i.groupId)} AND e.end_date IS NULL AND e.deleted_at IS NULL)`,
      );
    if (ctx.level === AccessLevel.AGGREGATED) {
      const r = await rows<{ status: string; n: number }>(ctx, q.sql(`SELECT s.status, count(*)::int AS n FROM students s`, 'GROUP BY s.status'), q.params);
      return { data: r.map((x) => ({ status: x.status, count: cell(x.n) })), records: 0 };
    }
    if (i.query) q.add(`s.full_name ILIKE ${q.p(like(String(i.query)))}`);
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT s.id, s.full_name, s.status, ${full ? 's.birth_date, s.school,' : ''}
                (SELECT string_agg(g.name, ', ') FROM group_enrollments e JOIN groups g ON g.id = e.group_id
                  WHERE e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL) AS groups
           FROM students s`,
        `ORDER BY s.full_name LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({
        id: x.id,
        name: full ? x.full_name : firstName(x.full_name),
        status: x.status,
        groups: x.groups,
        ...(full ? { birthDate: x.birth_date, school: x.school } : {}),
      })),
      ctx,
    );
  },
};

const getParents: DataTool = {
  name: 'get_parents',
  category: DataCategory.PARENTS,
  minLevel: AccessLevel.READ_LIMITED,
  description: 'Родители учеников: имя, кем приходится, дети. Телефон — только при полном доступе.',
  input: z.object({ studentId: uuid.optional(), query: text().optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('u.deleted_at IS NULL').add('ps.deleted_at IS NULL').add(`u.role = 'PARENT'`);
    scopeStudents(q, ctx.scope, 'ps.student_id');
    if (ctx.scope.parentId) q.add(`u.id = ${q.p(ctx.scope.parentId)}`);
    if (i.studentId) q.add(`ps.student_id = ${q.p(i.studentId)}`);
    if (i.query) q.add(`u.full_name ILIKE ${q.p(like(String(i.query)))}`);
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT u.id, u.full_name, ${full ? 'u.phone,' : ''} string_agg(DISTINCT ps.relation::text, ', ') AS relation,
                string_agg(DISTINCT s.full_name, ', ') AS children
           FROM users u JOIN parent_students ps ON ps.parent_id = u.id JOIN students s ON s.id = ps.student_id AND s.deleted_at IS NULL`,
        `GROUP BY u.id ORDER BY u.full_name LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({ name: x.full_name, relation: x.relation, children: x.children, ...(full ? { phone: x.phone } : {}) })),
      ctx,
    );
  },
};

const getGroups: DataTool = {
  name: 'get_groups',
  category: DataCategory.GROUPS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Группы: курс, филиал, расписание, заполненность, ментор. На уровне статистики — только свободные места по группам.',
  input: z.object({ query: text().optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('g.deleted_at IS NULL').add(`g.status IN ('active', 'recruiting')`);
    scopeGroups(q, ctx.scope);
    if (i.query) q.add(`(g.name ILIKE ${q.p(like(String(i.query)))} OR c.name ILIKE ${q.p(like(String(i.query)))})`);
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT g.id, g.name, c.name AS course, b.name AS branch, g.schedule, g.capacity, g.room, u.full_name AS mentor,
                (SELECT count(*)::int FROM group_enrollments e WHERE e.group_id = g.id AND e.end_date IS NULL AND e.deleted_at IS NULL) AS enrolled
           FROM groups g JOIN courses c ON c.id = g.course_id LEFT JOIN branches b ON b.id = g.branch_id LEFT JOIN users u ON u.id = g.mentor_id`,
        `ORDER BY c.name, g.name LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    if (ctx.level === AccessLevel.AGGREGATED)
      return listResult(
        r.map((x) => ({ group: x.name, course: x.course, branch: x.branch, schedule: slots(x.schedule), freePlaces: Math.max(x.capacity - x.enrolled, 0) })),
        ctx,
      );
    const full = ctx.level === AccessLevel.READ_FULL;
    return listResult(
      r.map((x) => ({
        id: x.id,
        group: x.name,
        course: x.course,
        branch: x.branch,
        schedule: slots(x.schedule),
        enrolled: x.enrolled,
        capacity: x.capacity,
        ...(full ? { mentor: firstName(x.mentor), room: x.room } : {}),
      })),
      ctx,
    );
  },
};

const getCourses: DataTool = {
  name: 'get_courses',
  category: DataCategory.PROGRAMS,
  minLevel: AccessLevel.READ_LIMITED,
  description: 'Направления и программы обучения: название, описание, возраст.',
  input: z.object({ ...page }).strict(),
  async run(ctx) {
    const q = new Q().add('c.deleted_at IS NULL').add('c.is_active');
    if (ctx.scope.groupIds) q.add(`EXISTS (SELECT 1 FROM groups g WHERE g.course_id = c.id AND g.id = ANY(${q.p(ctx.scope.groupIds)}::uuid[]))`);
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT c.name, c.direction, c.level, c.description, c.age_from, c.age_to,
                (SELECT string_agg(p.name || COALESCE(': ' || p.description, ''), '; ') FROM programs p WHERE p.course_id = c.id AND p.deleted_at IS NULL AND p.is_active) AS programs
           FROM courses c`,
        `ORDER BY c.name LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({
        course: x.name,
        direction: x.direction,
        level: x.level,
        description: x.description,
        ages: x.age_from || x.age_to ? `${x.age_from ?? '?'}–${x.age_to ?? '?'}` : null,
        programs: x.programs,
      })),
      ctx,
    );
  },
};

const getMethodology: DataTool = {
  name: 'get_methodology',
  category: DataCategory.METHODOLOGY,
  minLevel: AccessLevel.READ_LIMITED,
  description: 'Уроки методики: тема, краткое содержание для родителей, домашнее задание; при полном доступе — цели, план, оборудование.',
  input: z.object({ program: text(80).optional(), number: z.number().int().min(1).max(1000).optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('ml.deleted_at IS NULL').add('NOT ml.is_hidden');
    if (ctx.scope.groupIds) q.add(`ml.program_id IN (SELECT g.program_id FROM groups g WHERE g.id = ANY(${q.p(ctx.scope.groupIds)}::uuid[]))`);
    if (i.program) q.add(`p.name ILIKE ${q.p(like(String(i.program)))}`);
    if (i.number) q.add(`ml.number = ${q.p(i.number)}`);
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT p.name AS program, ml.number, ml.topic, ml.parent_summary, ml.homework ${full ? ', ml.goals, ml.plan, ml.equipment' : ''}
           FROM methodology_lessons ml JOIN programs p ON p.id = ml.program_id`,
        `ORDER BY p.name, ml.number LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({
        program: x.program,
        number: x.number,
        topic: x.topic,
        forParents: x.parent_summary,
        homework: x.homework,
        ...(full ? { goals: x.goals, plan: x.plan, equipment: x.equipment } : {}),
      })),
      ctx,
    );
  },
};

const getSchedule: DataTool = {
  name: 'get_schedule',
  category: DataCategory.SCHEDULE,
  minLevel: AccessLevel.READ_LIMITED,
  description:
    'Расписание. Ограниченный доступ — недельное расписание групп; полный — занятия за период (до 31 дня): дата, время, группа, статус, номер урока.',
  input: z.object({ from: dateStr.optional(), to: dateStr.optional(), groupId: uuid.optional(), ...page }).strict(),
  async run(ctx, i) {
    if (ctx.level !== AccessLevel.READ_FULL) {
      // weekly timetable of groups only: no lessons, no mentors, no headcounts
      const g = await getGroups.run({ ...ctx, level: AccessLevel.AGGREGATED }, { query: undefined });
      return { ...g, data: (g.data as Record<string, unknown>[]).map(({ group, course, branch, schedule }) => ({ group, course, branch, schedule })) };
    }
    const from = i.from ?? new Date().toISOString().slice(0, 10);
    const toMax = new Date(new Date(`${from}T00:00:00Z`).getTime() + 31 * 86_400_000).toISOString().slice(0, 10);
    const to = i.to && i.to < toMax ? i.to : toMax;
    const q = new Q().add('l.deleted_at IS NULL');
    q.add(`(l.starts_at AT TIME ZONE 'Asia/Almaty')::date BETWEEN ${q.p(from)}::date AND ${q.p(to)}::date`);
    scopeGroups(q, ctx.scope, 'l.group_id');
    if (i.groupId) q.add(`l.group_id = ${q.p(i.groupId)}`);
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT to_char(l.starts_at AT TIME ZONE 'Asia/Almaty', 'YYYY-MM-DD HH24:MI') AS at, g.name AS group, l.status, l.program_number, l.cancel_reason
           FROM lessons l JOIN groups g ON g.id = l.group_id`,
        `ORDER BY l.starts_at LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({ at: x.at, group: x.group, status: x.status, lesson: x.program_number, cancelReason: x.cancel_reason })),
      ctx,
    );
  },
};

const getAttendance: DataTool = {
  name: 'get_attendance_statistics',
  category: DataCategory.ATTENDANCE,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Посещаемость за последние N дней (до 90). Статистика — процент по группам; ограниченный — по ученикам; полный — по занятиям.',
  input: z.object({ days: z.number().int().min(1).max(90).optional(), groupId: uuid.optional(), studentId: uuid.optional(), ...page }).strict(),
  async run(ctx, i) {
    const days = i.days ?? 30;
    const q = new Q().add('l.deleted_at IS NULL');
    q.add(`l.starts_at > now() - make_interval(days => ${q.p(days)}::int)`);
    scopeGroups(q, ctx.scope, 'l.group_id');
    scopeStudents(q, ctx.scope, 'a.student_id');
    if (i.groupId) q.add(`l.group_id = ${q.p(i.groupId)}`);
    if (i.studentId) q.add(`a.student_id = ${q.p(i.studentId)}`);
    const base = `FROM attendance a JOIN lessons l ON l.id = a.lesson_id JOIN groups g ON g.id = l.group_id JOIN students s ON s.id = a.student_id`;
    if (ctx.level === AccessLevel.AGGREGATED) {
      const r = await rows<Record<string, any>>(
        ctx,
        q.sql(
          `SELECT g.name, count(DISTINCT a.student_id)::int AS students, count(*)::int AS marks, count(*) FILTER (WHERE a.status IN ('present','late'))::int AS present ${base}`,
          `GROUP BY g.name ORDER BY g.name LIMIT ${q.p(ctx.limit)}`,
        ),
        q.params,
      );
      // groups with fewer than MIN_CELL children could identify a child: suppressed
      return listResult(
        r.map((x) =>
          x.students < MIN_CELL
            ? { group: x.name, attendanceRate: 'скрыто (мало учеников)' }
            : { group: x.name, attendanceRate: `${Math.round((100 * x.present) / Math.max(x.marks, 1))}%` },
        ),
        ctx,
      );
    }
    if (ctx.level === AccessLevel.READ_LIMITED) {
      const r = await rows<Record<string, any>>(
        ctx,
        q.sql(
          `SELECT s.full_name, g.name AS group, count(*)::int AS marks, count(*) FILTER (WHERE a.status IN ('present','late'))::int AS present,
                  count(*) FILTER (WHERE a.status = 'absent')::int AS absent ${base}`,
          `GROUP BY s.full_name, g.name ORDER BY s.full_name LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
        ),
        q.params,
      );
      return listResult(
        r.map((x) => ({ student: firstName(x.full_name), group: x.group, present: x.present, absent: x.absent, marked: x.marks })),
        ctx,
      );
    }
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT s.full_name, g.name AS group, to_char(l.starts_at AT TIME ZONE 'Asia/Almaty', 'YYYY-MM-DD') AS day, a.status, a.comment ${base}`,
        `ORDER BY l.starts_at DESC LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({ student: firstName(x.full_name), group: x.group, day: x.day, status: x.status, comment: x.comment })),
      ctx,
    );
  },
};

const getProgress: DataTool = {
  name: 'get_student_progress',
  category: DataCategory.PROGRESS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Прогресс: отзывы менторов об уроках и навыки. Статистика — число отзывов и средняя оценка по группам; полный — тексты отзывов.',
  input: z.object({ studentId: uuid.optional(), days: z.number().int().min(1).max(365).optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('f.deleted_at IS NULL');
    q.add(`l.starts_at > now() - make_interval(days => ${q.p(i.days ?? 90)}::int)`);
    scopeGroups(q, ctx.scope, 'l.group_id');
    scopeStudents(q, ctx.scope, 'f.student_id');
    // parents see only feedback the centre has actually sent
    if (ctx.profile === AiProfile.PARENT) q.add('l.feedback_sent_at IS NOT NULL');
    if (i.studentId) q.add(`f.student_id = ${q.p(i.studentId)}`);
    const base = `FROM lesson_feedback f JOIN lessons l ON l.id = f.lesson_id JOIN groups g ON g.id = l.group_id JOIN students s ON s.id = f.student_id`;
    if (ctx.level === AccessLevel.AGGREGATED) {
      const r = await rows<Record<string, any>>(
        ctx,
        q.sql(
          `SELECT g.name, count(DISTINCT f.student_id)::int AS students, count(*)::int AS n, round(avg(f.rating)::numeric, 1)::float AS avg ${base}`,
          `GROUP BY g.name LIMIT ${q.p(ctx.limit)}`,
        ),
        q.params,
      );
      return listResult(
        r.map((x) =>
          x.students < MIN_CELL ? { group: x.name, feedback: 'скрыто (мало учеников)' } : { group: x.name, feedbackCount: x.n, averageRating: x.avg },
        ),
        ctx,
      );
    }
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT s.full_name, g.name AS group, to_char(l.starts_at AT TIME ZONE 'Asia/Almaty', 'YYYY-MM-DD') AS day, f.rating, ${full ? 'f.text,' : ''}
                (SELECT string_agg(sk.name, ', ') FROM skills sk WHERE sk.id = ANY(f.skill_ids)) AS skills ${base}`,
        `ORDER BY l.starts_at DESC LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({
        student: firstName(x.full_name),
        group: x.group,
        day: x.day,
        rating: x.rating,
        skills: x.skills,
        ...(full ? { feedback: x.text } : {}),
      })),
      ctx,
    );
  },
};

const getMentors: DataTool = {
  name: 'get_mentors',
  category: DataCategory.MENTORS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Преподаватели: имя, должность, группы. Статистика — только количество. Зарплаты здесь не бывает.',
  input: z.object({ ...page }).strict(),
  async run(ctx) {
    const q = new Q().add('u.deleted_at IS NULL').add(`u.role = 'MENTOR'`).add(`u.status <> 'blocked'`);
    if (ctx.scope.groupIds) q.add(`u.id IN (SELECT g.mentor_id FROM groups g WHERE g.id = ANY(${q.p(ctx.scope.groupIds)}::uuid[]))`);
    if (ctx.level === AccessLevel.AGGREGATED) {
      const [r] = await rows<{ n: number }>(ctx, q.sql(`SELECT count(*)::int AS n FROM users u`), q.params);
      return { data: { mentors: r?.n ?? 0 }, records: 0 };
    }
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT u.full_name, u.position, ${full ? 'u.phone,' : ''} (SELECT string_agg(g.name, ', ') FROM groups g WHERE g.mentor_id = u.id AND g.deleted_at IS NULL) AS groups FROM users u`,
        `ORDER BY u.full_name LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({ name: full ? x.full_name : firstName(x.full_name), position: x.position, groups: x.groups, ...(full ? { phone: x.phone } : {}) })),
      ctx,
    );
  },
};

const getPrices: DataTool = {
  name: 'get_public_prices',
  category: DataCategory.PRICES,
  minLevel: AccessLevel.READ_LIMITED,
  description: 'Стоимость обучения: опубликованные цены из базы знаний; при полном доступе — также тарифы CRM.',
  input: z.object({}).strict(),
  async run(ctx) {
    const kb = await rows<Record<string, any>>(
      ctx,
      `SELECT title, content FROM wa_knowledge_items WHERE deleted_at IS NULL AND published AND kind = 'price' ORDER BY sort, created_at LIMIT $1`,
      [ctx.limit],
    );
    const data: unknown[] = kb.map((x) => ({ title: x.title, price: x.content }));
    if (ctx.level === AccessLevel.READ_FULL) {
      const t = await rows<Record<string, any>>(
        ctx,
        `SELECT t.name, t.type, t.price, c.name AS course FROM tariffs t LEFT JOIN courses c ON c.id = t.course_id WHERE t.deleted_at IS NULL AND t.is_active ORDER BY t.name LIMIT $1`,
        [ctx.limit],
      );
      data.push(...t.map((x) => ({ tariff: x.name, course: x.course, type: x.type, priceTenge: tenge(x.price) })));
    }
    return listResult(data, ctx);
  },
};

const getPayments: DataTool = {
  name: 'get_payment_statistics',
  category: DataCategory.PAYMENTS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Оплаты и начисления по месяцам. Статистика — суммы; ограниченный — счета без имён семей; полный — с именами и способом оплаты.',
  input: z.object({ months: z.number().int().min(1).max(12).optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('i.deleted_at IS NULL').add(`i.status <> 'cancelled'`);
    q.add(`i.period >= date_trunc('month', now() - make_interval(months => ${q.p(i.months ?? 3)}::int))::date`);
    scopeStudents(q, ctx.scope, 'i.student_id');
    if (ctx.scope.parentId) q.add(`i.parent_id = ${q.p(ctx.scope.parentId)}`);
    if (ctx.level === AccessLevel.AGGREGATED) {
      const r = await rows<Record<string, any>>(
        ctx,
        q.sql(
          `SELECT to_char(i.period, 'YYYY-MM') AS period, count(*)::int AS invoices, sum(i.amount)::bigint AS billed, sum(i.paid_amount)::bigint AS paid FROM invoices i`,
          `GROUP BY 1 ORDER BY 1 DESC LIMIT ${q.p(ctx.limit)}`,
        ),
        q.params,
      );
      return listResult(
        r.map((x) => ({ month: x.period, invoices: x.invoices, billedTenge: tenge(x.billed), paidTenge: tenge(x.paid) })),
        ctx,
      );
    }
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT to_char(i.period, 'YYYY-MM') AS period, i.amount, i.paid_amount, i.status, i.due_date, s.full_name AS student ${full ? ", u.full_name AS parent, (SELECT string_agg(DISTINCT p.method, ', ') FROM payments p WHERE p.invoice_id = i.id AND p.deleted_at IS NULL) AS methods, (SELECT max(p.paid_at) FROM payments p WHERE p.invoice_id = i.id AND p.deleted_at IS NULL) AS last_paid" : ''}
           FROM invoices i JOIN students s ON s.id = i.student_id JOIN users u ON u.id = i.parent_id`,
        `ORDER BY i.period DESC, s.full_name LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    // parents see their own invoices with the child's name; limited admin view hides families
    const showChild = full || ctx.profile === AiProfile.PARENT;
    return listResult(
      r.map((x) => ({
        month: x.period,
        amountTenge: tenge(x.amount),
        paidTenge: tenge(x.paid_amount),
        status: x.status,
        dueDate: x.due_date,
        ...(showChild ? { student: firstName(x.student) } : {}),
        ...(full ? { parent: x.parent, methods: x.methods, lastPaidAt: x.last_paid } : {}),
      })),
      ctx,
    );
  },
};

const getDebts: DataTool = {
  name: 'get_debts',
  category: DataCategory.DEBTS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Задолженности: просроченные неоплаченные счета. Статистика — общая сумма и число семей.',
  input: z.object({ ...page }).strict(),
  async run(ctx) {
    const q = new Q()
      .add('i.deleted_at IS NULL')
      .add(`i.status IN ('unpaid','partial','overdue')`)
      .add('i.due_date < now()::date')
      .add('i.amount > i.paid_amount');
    scopeStudents(q, ctx.scope, 'i.student_id');
    if (ctx.scope.parentId) q.add(`i.parent_id = ${q.p(ctx.scope.parentId)}`);
    if (ctx.level === AccessLevel.AGGREGATED) {
      const [r] = await rows<Record<string, any>>(
        ctx,
        q.sql(`SELECT count(DISTINCT i.parent_id)::int AS families, COALESCE(sum(i.amount - i.paid_amount), 0)::bigint AS debt FROM invoices i`),
        q.params,
      );
      return { data: { families: cell(r?.families ?? 0), totalDebtTenge: tenge(r?.debt ?? 0) }, records: 0 };
    }
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT s.full_name AS student, u.full_name AS parent, ${full ? 'u.phone,' : ''} sum(i.amount - i.paid_amount)::bigint AS debt, min(i.due_date) AS since
           FROM invoices i JOIN students s ON s.id = i.student_id JOIN users u ON u.id = i.parent_id`,
        `GROUP BY s.full_name, u.full_name ${full ? ', u.phone' : ''} ORDER BY debt DESC LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({ student: firstName(x.student), debtTenge: tenge(x.debt), overdueSince: x.since, ...(full ? { parent: x.parent, phone: x.phone } : {}) })),
      ctx,
    );
  },
};

const getContracts: DataTool = {
  name: 'get_contracts',
  category: DataCategory.CONTRACTS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Договоры: номер, статус, тариф, дата начала, день оплаты. Статистика — количество по статусам.',
  input: z.object({ status: z.enum(['draft', 'active', 'terminated', 'expired']).optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('c.deleted_at IS NULL');
    scopeStudents(q, ctx.scope, 'c.student_id');
    if (ctx.scope.parentId) q.add(`c.parent_id = ${q.p(ctx.scope.parentId)}`);
    if (i.status) q.add(`c.status = ${q.p(i.status)}`);
    if (ctx.level === AccessLevel.AGGREGATED) {
      const r = await rows<Record<string, any>>(ctx, q.sql(`SELECT c.status, count(*)::int AS n FROM contracts c`, 'GROUP BY c.status'), q.params);
      return { data: r.map((x) => ({ status: x.status, count: x.n })), records: 0 };
    }
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT c.number, c.status, c.start_date, c.end_date, c.payment_day, t.name AS tariff, s.full_name AS student ${full ? ', u.full_name AS parent, c.notes' : ''}
           FROM contracts c JOIN tariffs t ON t.id = c.tariff_id JOIN students s ON s.id = c.student_id JOIN users u ON u.id = c.parent_id`,
        `ORDER BY c.number LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({
        number: x.number,
        status: x.status,
        tariff: x.tariff,
        startDate: x.start_date,
        endDate: x.end_date,
        paymentDay: x.payment_day,
        student: firstName(x.student),
        ...(full ? { parent: x.parent, notes: x.notes } : {}),
      })),
      ctx,
    );
  },
};

const getFinance: DataTool = {
  name: 'get_finance_summary',
  category: DataCategory.FINANCE,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Финансы центра за месяц: начислено, оплачено, расходы, зарплаты, результат. Без персональных данных.',
  input: z
    .object({
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .optional(),
    })
    .strict(),
  async run(ctx, i) {
    const month = i.month ?? new Date().toISOString().slice(0, 7);
    const [r] = await rows<Record<string, any>>(
      ctx,
      `SELECT (SELECT COALESCE(sum(amount), 0) FROM invoices WHERE to_char(period, 'YYYY-MM') = $1 AND status <> 'cancelled' AND deleted_at IS NULL)::bigint AS billed,
              (SELECT COALESCE(sum(amount), 0) FROM payments WHERE to_char(paid_at, 'YYYY-MM') = $1 AND deleted_at IS NULL)::bigint AS paid,
              (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE to_char(date, 'YYYY-MM') = $1 AND deleted_at IS NULL)::bigint AS expenses,
              (SELECT COALESCE(sum(total), 0) FROM mentor_payrolls WHERE to_char(period, 'YYYY-MM') = $1 AND deleted_at IS NULL)::bigint AS payroll`,
      [month],
    );
    const v = { billed: tenge(r.billed), paid: tenge(r.paid), expenses: tenge(r.expenses), payroll: tenge(r.payroll) };
    return { data: { month, ...v, resultTenge: v.paid - v.expenses - v.payroll }, records: 0 };
  },
};

const getLeads: DataTool = {
  name: 'get_leads',
  category: DataCategory.LEADS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Заявки CRM: воронка по статусам; записи — имя, ребёнок, статус, источник, сколько дней ждёт.',
  input: z.object({ status: z.enum(['new', 'contacted', 'trial', 'contract', 'rejected']).optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('l.deleted_at IS NULL');
    if (i.status) q.add(`l.status = ${q.p(i.status)}`);
    if (ctx.level === AccessLevel.AGGREGATED) {
      const r = await rows<Record<string, any>>(
        ctx,
        q.sql(`SELECT l.status, l.source, count(*)::int AS n FROM leads l`, 'GROUP BY l.status, l.source ORDER BY 1, 2'),
        q.params,
      );
      return { data: r, records: 0 };
    }
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT l.name, l.child_name, l.child_age, l.status, l.source, ${full ? 'l.phone, l.comment,' : ''} (now()::date - COALESCE(l.status_changed_at, l.created_at)::date) AS days FROM leads l`,
        `ORDER BY l.created_at DESC LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({
        name: full ? x.name : firstName(x.name),
        child: firstName(x.child_name),
        childAge: x.child_age,
        status: x.status,
        source: x.source,
        daysInStatus: x.days,
        ...(full ? { phone: x.phone, comment: x.comment } : {}),
      })),
      ctx,
    );
  },
};

const getTasks: DataTool = {
  name: 'get_tasks',
  category: DataCategory.TASKS,
  minLevel: AccessLevel.AGGREGATED,
  description: 'Задачи сотрудников: название, статус, приоритет, срок, исполнитель.',
  input: z.object({ status: z.enum(['new', 'in_progress', 'done']).optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('t.deleted_at IS NULL');
    // a mentor sees only tasks assigned to them or about their groups
    if (ctx.scope.mentorId) q.add(`(t.assignee_id = ${q.p(ctx.scope.mentorId)} OR t.group_id = ANY(${q.p(ctx.scope.groupIds ?? [])}::uuid[]))`);
    if (i.status) q.add(`t.status = ${q.p(i.status)}`);
    if (ctx.level === AccessLevel.AGGREGATED) {
      const r = await rows<Record<string, any>>(
        ctx,
        q.sql(
          `SELECT t.status, count(*)::int AS n, count(*) FILTER (WHERE t.due_at < now() AND t.status <> 'done')::int AS overdue FROM tasks t`,
          'GROUP BY t.status',
        ),
        q.params,
      );
      return { data: r, records: 0 };
    }
    const full = ctx.level === AccessLevel.READ_FULL;
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(
        `SELECT t.title, t.status, t.priority, t.due_at, u.full_name AS assignee ${full ? ', t.description' : ''} FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id`,
        `ORDER BY t.due_at NULLS LAST LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`,
      ),
      q.params,
    );
    return listResult(
      r.map((x) => ({
        title: x.title,
        status: x.status,
        priority: x.priority,
        dueAt: x.due_at,
        assignee: firstName(x.assignee),
        ...(full ? { description: x.description } : {}),
      })),
      ctx,
    );
  },
};

const getContacts: DataTool = {
  name: 'get_business_contacts',
  category: DataCategory.ORG_CONTACTS,
  minLevel: AccessLevel.READ_LIMITED,
  description: 'Контакты центра: филиалы, адреса, телефоны, опубликованные контакты из базы знаний.',
  input: z.object({}).strict(),
  async run(ctx) {
    const b = await rows<Record<string, any>>(ctx, `SELECT name, address, phone FROM branches WHERE deleted_at IS NULL AND is_active ORDER BY name LIMIT $1`, [
      ctx.limit,
    ]);
    const k = await rows<Record<string, any>>(
      ctx,
      `SELECT title, content FROM wa_knowledge_items WHERE deleted_at IS NULL AND published AND kind IN ('address','contact') ORDER BY sort LIMIT $1`,
      [ctx.limit],
    );
    return listResult([...b.map((x) => ({ branch: x.name, address: x.address, phone: x.phone })), ...k.map((x) => ({ title: x.title, info: x.content }))], ctx);
  },
};

const getFaq: DataTool = {
  name: 'get_faq',
  category: DataCategory.FAQ,
  minLevel: AccessLevel.READ_LIMITED,
  description: 'Частые вопросы и опубликованные сведения центра (FAQ, направления, возраст, методики, прочее).',
  input: z.object({ query: text().optional(), ...page }).strict(),
  async run(ctx, i) {
    const q = new Q().add('deleted_at IS NULL').add('published').add(`kind IN ('faq','direction','age','methodology','schedule','other')`);
    if (i.query) q.add(`(title ILIKE ${q.p(like(String(i.query)))} OR content ILIKE ${q.p(like(String(i.query)))})`);
    const r = await rows<Record<string, any>>(
      ctx,
      q.sql(`SELECT kind, title, content FROM wa_knowledge_items`, `ORDER BY kind, sort LIMIT ${q.p(ctx.limit)} OFFSET ${q.p(ctx.offset)}`),
      q.params,
    );
    return listResult(
      r.map((x) => ({ kind: x.kind, question: x.title, answer: x.content })),
      ctx,
    );
  },
};

const getMoneyWatch: DataTool = {
  name: 'get_money_watch',
  category: DataCategory.FINANCE,
  minLevel: AccessLevel.AGGREGATED,
  description:
    'Куда уходят деньги за месяц: статьи расходов и зарплаты против обычного уровня и находки проверки (двойные записи и оплаты, переплаты, договоры без счёта, резкий рост статьи, крупные скидки, расходы без комментария). Без персональных данных.',
  input: z
    .object({
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .optional(),
    })
    .strict(),
  async run(ctx, i) {
    const period = `${i.month ?? todayLocal().slice(0, 7)}-01`;
    const books = await loadBooks((sql, params) => ctx.m.query(sql, params), period);
    // what the admin already marked «всё в порядке» is not news
    const checked = new Set((await rows<{ key: string }>(ctx, `SELECT key FROM money_watch_dismissals WHERE period = $1`, [period])).map((r) => r.key));
    const findings = detect(books)
      .filter((f) => !checked.has(f.key))
      .map((f) => ({ severity: f.severity, type: f.type, tenge: tenge(f.amount), text: describeFinding(f) }));
    const outflows = outflowsOf(books).map((o) => ({
      item: o.kind === 'payroll' ? 'Зарплаты менторов' : o.category,
      tenge: tenge(o.amount),
      sharePercent: Math.round(o.share * 100),
      usualTenge: o.average === null ? null : tenge(o.average),
    }));
    return {
      data: { month: period.slice(0, 7), outflows, findings, checkedByAdmin: checked.size, page: '/admin/money' },
      records: findings.length,
      note: findings.length ? undefined : 'Проверка не нашла расхождений за месяц.',
    };
  },
};

export const DATA_TOOLS: DataTool[] = [
  getStudents,
  getParents,
  getGroups,
  getCourses,
  getMethodology,
  getSchedule,
  getAttendance,
  getProgress,
  getMentors,
  getPrices,
  getPayments,
  getDebts,
  getContracts,
  getFinance,
  getMoneyWatch,
  getLeads,
  getTasks,
  getContacts,
  getFaq,
];

export const TOOL_BY_NAME = new Map(DATA_TOOLS.map((t) => [t.name, t]));

/** Tools a profile can call at the given effective levels (used to build the model's tool list). */
export const usableTools = (levels: Record<DataCategory, AccessLevel>) => DATA_TOOLS.filter((t) => atLeast(levels[t.category], t.minLevel));
