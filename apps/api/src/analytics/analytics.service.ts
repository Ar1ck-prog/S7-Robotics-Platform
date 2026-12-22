import { forecast, ForecastRow } from './forecast';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { todayLocal } from '../common/time';
import { monthBounds, shiftMonth } from '../finance/money';
import { SettingsService } from '../settings/settings.service';

export interface Slice {
  period: string;
  branchId?: string;
  direction?: string;
  groupId?: string;
  mentorId?: string;
}

const LOCAL = `(l.starts_at AT TIME ZONE 'Asia/Almaty')::date`;

/**
 * Admin dashboard (spec 5.6). Money definitions:
 *   billed  = sum of the month's invoices (not cancelled)  — same numbers as the Finance page
 *   paid    = what is paid on those invoices
 *   profit  = billed − mentor pay − expenses (accrual basis)
 * A slice (branch / direction / group / mentor) carries its share of mentor pay (by held lessons) and of expenses (by children).
 */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly ds: DataSource,
    private readonly settings: SettingsService,
  ) {}

  /** SQL condition on a groups alias + params for the slice. */
  private groupFilter(s: Slice, alias = 'g', params: unknown[] = []) {
    const cond = [`${alias}.deleted_at IS NULL`];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      cond.push(sql.replace('?', `$${params.length}`));
    };
    if (s.branchId) add(`${alias}.branch_id = ?`, s.branchId);
    if (s.groupId) add(`${alias}.id = ?`, s.groupId);
    if (s.mentorId) add(`${alias}.mentor_id = ?`, s.mentorId);
    if (s.direction) add(`${alias}.course_id IN (SELECT id FROM courses WHERE direction = ?)`, s.direction);
    return { cond: cond.join(' AND '), params };
  }
  private sliced(s: Slice) {
    return !!(s.branchId || s.groupId || s.mentorId || s.direction);
  }

  async money(s: Slice) {
    const { cond, params } = this.groupFilter(s);
    const p = params.length;
    const [inv] = await this.ds.query(
      `SELECT COALESCE(sum(i.amount), 0)::float8 AS billed, COALESCE(sum(i.paid_amount), 0)::float8 AS paid, count(*)::int AS invoices,
              COALESCE(sum(i.amount - i.paid_amount) FILTER (WHERE i.status = 'overdue'), 0)::float8 AS overdue
         FROM invoices i JOIN contracts c ON c.id = i.contract_id
        WHERE i.deleted_at IS NULL AND i.status <> 'cancelled' AND i.period = $${p + 1}
          ${this.sliced(s) ? `AND c.group_id IN (SELECT g.id FROM groups g WHERE ${cond})` : ''}`,
      [...params, s.period],
    );
    const { from, to } = monthBounds(s.period);
    let payroll: number;
    let expenses: number;
    if (this.sliced(s)) {
      // a slice carries its share: mentor pay by held lessons, expenses by children
      const gs = await this.groupStats(s);
      payroll = gs.reduce((sum, g) => sum + g.payShare, 0);
      expenses = gs.reduce((sum, g) => sum + g.expenseShare, 0);
    } else {
      const [pay] = await this.ds.query(`SELECT COALESCE(sum(total), 0)::float8 AS v FROM mentor_payrolls WHERE deleted_at IS NULL AND period = $1`, [
        s.period,
      ]);
      const [exp] = await this.ds.query(`SELECT COALESCE(sum(amount), 0)::float8 AS v FROM expenses WHERE deleted_at IS NULL AND date BETWEEN $1 AND $2`, [
        from,
        to,
      ]);
      payroll = pay.v;
      expenses = exp.v;
    }
    const [rcv] = await this.ds.query(
      `SELECT COALESCE(sum(amount), 0)::float8 AS received FROM payments WHERE deleted_at IS NULL AND paid_at BETWEEN $1 AND $2`,
      [from, to],
    );
    return {
      billed: inv.billed as number,
      paid: inv.paid as number,
      debt: (inv.billed - inv.paid) as number,
      overdue: inv.overdue as number,
      invoices: inv.invoices as number,
      avgCheck: inv.invoices ? Math.round(inv.billed / inv.invoices / 100) * 100 : 0, // whole tenge
      received: rcv.received as number,
      payroll,
      expenses,
      profit: inv.billed - payroll - expenses,
    };
  }

  async tuitionForecast(s: Slice) {
    const { from, to } = monthBounds(s.period);
    const today = todayLocal();
    const { cond, params } = this.groupFilter(s, 'g', [from, to, today]);
    const onlyGroups = !!(s.groupId || s.direction || s.mentorId);
    // One enrolment per student, including recruiting groups with enrolled students.
    const rows: ForecastRow[] = await this.ds.query(
      `WITH roster AS (
        SELECT DISTINCT ON (e.student_id) e.student_id, g.name AS "groupName", c.name AS course, c.level
        FROM group_enrollments e JOIN groups g ON g.id=e.group_id JOIN courses c ON c.id=g.course_id
        WHERE ${cond} AND e.deleted_at IS NULL AND e.start_date <= LEAST($2::date,$3::date)
          AND (e.end_date IS NULL OR e.end_date >= LEAST($2::date,$3::date))
        ORDER BY e.student_id,e.start_date DESC,e.id
      ), bills AS (
        SELECT i.student_id, sum(i.amount)::float8 AS billed, sum(i.paid_amount)::float8 AS paid,
          sum(GREATEST(i.amount-i.paid_amount,0)) FILTER (WHERE i.due_date < $3::date)::float8 AS overdue
        FROM invoices i JOIN contracts ct ON ct.id=i.contract_id
        WHERE i.period=$1::date AND i.deleted_at IS NULL AND i.status <> 'cancelled'
          ${this.sliced(s) ? `AND ct.group_id IN (SELECT g.id FROM groups g WHERE ${cond})` : ''}
        GROUP BY i.student_id
      )
      SELECT gr.course,gr.level,gr."groupName",
        substring(st.notes from '(?i)(?:^|;) *стоимость +([0-9]{1,8}) *(?:;|$)')::float8 * 100 AS subscription,
        substring(st.notes from '(?i)(?:^|;) *дата оплаты +([0-9]{1,2}) *(?:;|$)')::int AS "dueDay",
        r.amount::float8 AS registered, b.billed,
        COALESCE(b.paid, CASE WHEN r.paid THEN r.amount ELSE 0 END)::float8 AS paid,
        COALESCE(b.overdue,0) AS overdue
      FROM students st LEFT JOIN roster gr ON gr.student_id=st.id
      LEFT JOIN bills b ON b.student_id=st.id
      LEFT JOIN student_payment_register r ON r.student_id=st.id AND r.period=$1::date
      WHERE st.deleted_at IS NULL AND st.status='active'
        AND (gr.student_id IS NOT NULL OR b.student_id IS NOT NULL
          ${onlyGroups ? '' : `OR ((r.student_id IS NOT NULL OR st.created_at::date <= $2::date) ${s.branchId ? 'AND st.branch_id=$4' : ''})`})`,
      params,
    );
    const tuition = forecast(rows, to, today);
    const recurring = onlyGroups ? [] : (await this.settings.get('forecast.recurring'))
      .filter(item => item.from <= from && (!s.branchId || item.branchId === s.branchId))
      .map(({ name, amount }) => ({ name, amount }));
    const recurringTotal = recurring.reduce((sum, item) => sum + item.amount, 0);
    return { ...tuition, recurring, totalExpected: tuition.expected + recurringTotal, monthlyMaximum: tuition.maximum + recurringTotal };
  }

  async dashboard(s: Slice) {
    const { cond, params } = this.groupFilter(s);
    const p = params.length;
    const { from, to } = monthBounds(s.period);
    const [people] = await this.ds.query(
      `SELECT
         (SELECT count(DISTINCT e.student_id)::int FROM group_enrollments e JOIN groups g ON g.id = e.group_id JOIN students st ON st.id = e.student_id
           WHERE ${cond} AND e.deleted_at IS NULL AND st.deleted_at IS NULL AND st.status = 'active' AND e.end_date IS NULL) AS students,
         (SELECT count(*)::int FROM groups g WHERE ${cond} AND g.status = 'active') AS groups,
         (SELECT count(DISTINCT g.mentor_id)::int FROM groups g WHERE ${cond} AND g.status = 'active') AS mentors,
         (SELECT count(DISTINCT e.student_id)::int FROM group_enrollments e JOIN groups g ON g.id = e.group_id
           WHERE ${cond} AND e.deleted_at IS NULL AND e.start_date BETWEEN $${p + 1} AND $${p + 2}
             AND NOT EXISTS (SELECT 1 FROM group_enrollments x WHERE x.student_id = e.student_id AND x.start_date < $${p + 1} AND x.deleted_at IS NULL)) AS "newStudents",
         (SELECT count(DISTINCT e.student_id)::int FROM group_enrollments e JOIN groups g ON g.id = e.group_id
           WHERE ${cond} AND e.deleted_at IS NULL AND e.end_date BETWEEN $${p + 1} AND $${p + 2}
             AND NOT EXISTS (SELECT 1 FROM group_enrollments x WHERE x.student_id = e.student_id AND x.end_date IS NULL AND x.deleted_at IS NULL)) AS "leftStudents"`,
      [...params, from, to],
    );
    const [att] = await this.ds.query(
      `SELECT count(*) FILTER (WHERE a.status IN ('present','late'))::int AS present, count(*)::int AS marked
         FROM attendance a JOIN lessons l ON l.id = a.lesson_id JOIN groups g ON g.id = l.group_id
        WHERE ${cond} AND l.deleted_at IS NULL AND ${LOCAL} BETWEEN $${p + 1} AND $${p + 2}`,
      [...params, from, to],
    );
    const [leads] = await this.ds.query(
      `SELECT count(*) FILTER (WHERE created_at >= $1::date AND created_at < ($2::date + 1))::int AS created,
              count(*) FILTER (WHERE status = 'contract' AND status_changed_at >= $1::date AND status_changed_at < ($2::date + 1))::int AS won,
              count(*) FILTER (WHERE status = 'rejected' AND status_changed_at >= $1::date AND status_changed_at < ($2::date + 1))::int AS lost,
              count(*) FILTER (WHERE status IN ('new','contacted','trial'))::int AS open
         FROM leads WHERE deleted_at IS NULL`,
      [from, to],
    );
    const closed = leads.won + leads.lost;
    const money = await this.money(s);
    return {
      period: s.period,
      people,
      forecast: await this.tuitionForecast(s),
      attendancePct: att.marked ? Math.round((att.present / att.marked) * 100) : null,
      leads: { ...leads, conversionPct: closed ? Math.round((leads.won / closed) * 100) : null },
      money,
      partners: await this.partners(s, money.profit),
      trend: await this.trend(s),
      directions: await this.directions(s),
      groups: await this.groupStats(s),
      attention: await this.attention(),
    };
  }

  /**
   * Each partner's share of the month's net profit (Settings → Партнёры и доли).
   * Only for the whole centre: a branch's or a group's profit is not what partners split. A loss pays nobody.
   */
  private async partners(s: Slice, profit: number) {
    if (this.sliced(s)) return null;
    const shares = await this.settings.get('partners.shares');
    if (!shares.length) return null;
    const base = Math.max(0, profit);
    return shares.map((sh) => ({ ...sh, amount: Math.round((base * sh.percent) / 100) }));
  }

  /** Last 6 months: billed, paid, payroll, expenses, profit. */
  private async trend(s: Slice) {
    const out = [];
    for (let i = 5; i >= 0; i--) {
      const period = shiftMonth(s.period, -i);
      const m = await this.money({ ...s, period });
      out.push({ period, billed: m.billed, paid: m.paid, payroll: m.payroll, expenses: m.expenses, profit: m.profit });
    }
    return out;
  }

  private directions(s: Slice) {
    const { cond, params } = this.groupFilter(s);
    return this.ds.query(
      `SELECT c.direction, count(DISTINCT e.student_id)::int AS students
         FROM group_enrollments e JOIN groups g ON g.id = e.group_id JOIN courses c ON c.id = g.course_id JOIN students st ON st.id = e.student_id
        WHERE ${cond} AND e.deleted_at IS NULL AND e.end_date IS NULL AND st.status = 'active' AND st.deleted_at IS NULL
        GROUP BY c.direction ORDER BY students DESC`,
      params,
    );
  }

  /**
   * Per group: fill, revenue, revenue per child and profitability =
   * revenue − mentor pay share (by held lessons) − expense share (by children).
   */
  async groupStats(s: Slice) {
    const { cond, params } = this.groupFilter(s);
    const p = params.length;
    const { from, to } = monthBounds(s.period);
    const rows: {
      id: string;
      name: string;
      mentorId: string | null;
      mentorName: string | null;
      capacity: number;
      students: number;
      revenue: number;
      lessons: number;
    }[] = await this.ds.query(
      `SELECT g.id, g.name, g.mentor_id AS "mentorId", u.full_name AS "mentorName", g.capacity,
              (SELECT count(*)::int FROM group_enrollments e JOIN students st ON st.id = e.student_id
                WHERE e.group_id = g.id AND e.end_date IS NULL AND e.deleted_at IS NULL AND st.status = 'active') AS students,
              (SELECT COALESCE(sum(i.amount), 0)::float8 FROM invoices i JOIN contracts c ON c.id = i.contract_id
                WHERE c.group_id = g.id AND i.period = $${p + 1} AND i.status <> 'cancelled' AND i.deleted_at IS NULL) AS revenue,
              (SELECT count(*)::int FROM lessons l WHERE l.group_id = g.id AND l.status = 'done' AND l.deleted_at IS NULL AND ${LOCAL} BETWEEN $${p + 2} AND $${p + 3}) AS lessons
         FROM groups g LEFT JOIN users u ON u.id = g.mentor_id
        WHERE ${cond} AND g.status = 'active' ORDER BY g.name`,
      [...params, s.period, from, to],
    );
    const pay: { mentorId: string; total: number; lessons: number }[] = await this.ds.query(
      `SELECT mentor_id AS "mentorId", total::float8 AS total, lessons FROM mentor_payrolls WHERE period = $1 AND deleted_at IS NULL`,
      [s.period],
    );
    const [exp] = await this.ds.query(`SELECT COALESCE(sum(amount), 0)::float8 AS total FROM expenses WHERE deleted_at IS NULL AND date BETWEEN $1 AND $2`, [
      from,
      to,
    ]);
    const [all] = await this.ds.query(
      `SELECT count(DISTINCT e.student_id)::int AS n FROM group_enrollments e JOIN students st ON st.id = e.student_id
        WHERE e.end_date IS NULL AND e.deleted_at IS NULL AND st.status = 'active'`,
    );
    // held lessons per mentor across all their groups (a slice must not get the whole salary)
    const perMentor: { mentorId: string; lessons: number }[] = await this.ds.query(
      `SELECT g.mentor_id AS "mentorId", count(*)::int AS lessons FROM lessons l JOIN groups g ON g.id = l.group_id
        WHERE l.status = 'done' AND l.deleted_at IS NULL AND g.mentor_id IS NOT NULL AND ${LOCAL} BETWEEN $1 AND $2 GROUP BY g.mentor_id`,
      [from, to],
    );
    const lessonsByMentor = new Map(perMentor.map((x) => [x.mentorId, x.lessons]));
    const tenge = (tiyn: number) => Math.round(tiyn / 100) * 100; // shares are estimates — show whole tenge
    return rows.map((r) => {
      const mp = pay.find((x) => x.mentorId === r.mentorId);
      const mentorLessons = r.mentorId ? (lessonsByMentor.get(r.mentorId) ?? 0) : 0;
      const payShare = mp && mentorLessons ? tenge((mp.total * r.lessons) / mentorLessons) : 0;
      const expenseShare = all.n ? tenge((exp.total * r.students) / all.n) : 0;
      return {
        ...r,
        fillPct: r.capacity ? Math.round((r.students / r.capacity) * 100) : 0,
        revenuePerStudent: r.students ? tenge(r.revenue / r.students) : 0,
        payShare,
        expenseShare,
        profit: r.revenue - payShare - expenseShare,
      };
    });
  }

  /** Lists that need the admin's attention today. */
  async attention() {
    const today = todayLocal();
    const streak = await this.settings.get('attendance.alertConsecutiveAbsences');
    const debtors = await this.ds.query(
      `SELECT i.parent_id AS "parentId", p.full_name AS "parentName", p.phone, string_agg(DISTINCT s.full_name, ', ') AS children,
              sum(i.amount - i.paid_amount)::float8 AS debt, min(i.due_date)::text AS "since", count(*)::int AS invoices
         FROM invoices i JOIN users p ON p.id = i.parent_id JOIN students s ON s.id = i.student_id
        WHERE i.deleted_at IS NULL AND i.status = 'overdue'
        GROUP BY i.parent_id, p.full_name, p.phone ORDER BY debt DESC LIMIT 10`,
    );
    const dueSoon = await this.ds.query(
      `SELECT i.id, s.full_name AS "studentName", p.full_name AS "parentName", (i.amount - i.paid_amount)::float8 AS "left", i.due_date::text AS "dueDate"
         FROM invoices i JOIN users p ON p.id = i.parent_id JOIN students s ON s.id = i.student_id
        WHERE i.deleted_at IS NULL AND i.status IN ('unpaid','partial') AND i.due_date BETWEEN $1 AND ($1::date + 7)
        ORDER BY i.due_date, "left" DESC LIMIT 10`,
      [today],
    );
    const absences = await this.ds.query(
      `WITH marked AS (
         SELECT a.student_id, a.status, l.starts_at, l.group_id,
                row_number() OVER (PARTITION BY a.student_id ORDER BY l.starts_at DESC) AS rn
           FROM attendance a JOIN lessons l ON l.id = a.lesson_id
          WHERE l.deleted_at IS NULL AND l.status = 'done')
       SELECT s.id AS "studentId", s.full_name AS "studentName", g.name AS "groupName", max(m.starts_at) AS "lastLesson"
         FROM marked m JOIN students s ON s.id = m.student_id JOIN groups g ON g.id = m.group_id
        WHERE m.rn <= $1 AND s.status = 'active' AND s.deleted_at IS NULL
        GROUP BY s.id, s.full_name, g.name
       HAVING count(*) = $1 AND bool_and(m.status IN ('absent','excused'))
        ORDER BY s.full_name LIMIT 15`,
      [streak],
    );
    const days = await this.settings.get('contracts.expiryReminderDays');
    const expiring = await this.ds.query(
      `SELECT c.id, c.number, c.end_date::text AS "endDate", s.full_name AS "studentName", p.full_name AS "parentName"
         FROM contracts c JOIN students s ON s.id = c.student_id JOIN users p ON p.id = c.parent_id
        WHERE c.deleted_at IS NULL AND c.status = 'active' AND c.end_date BETWEEN $1 AND ($1::date + $2::int) ORDER BY c.end_date LIMIT 10`,
      [today, days],
    );
    const tasks = await this.ds.query(
      `SELECT t.id, t.title, t.due_at AS "dueAt", u.full_name AS "assigneeName"
         FROM tasks t JOIN users u ON u.id = t.assignee_id
        WHERE t.deleted_at IS NULL AND t.status <> 'done' AND t.due_at < now() ORDER BY t.due_at LIMIT 10`,
    );
    return { debtors, dueSoon, absences, expiring, tasks };
  }

  /** Filter options for the dashboard. */
  async filters() {
    const [branches, directions, groups, mentors] = await Promise.all([
      this.ds.query(`SELECT id, name FROM branches WHERE deleted_at IS NULL ORDER BY name`),
      this.ds.query(`SELECT DISTINCT direction FROM courses WHERE deleted_at IS NULL AND direction IS NOT NULL ORDER BY direction`),
      this.ds.query(`SELECT id, name FROM groups WHERE deleted_at IS NULL AND status = 'active' ORDER BY name`),
      this.ds.query(`SELECT id, full_name AS name FROM users WHERE role = 'MENTOR' AND deleted_at IS NULL ORDER BY full_name`),
    ]);
    return { branches, directions: directions.map((d: { direction: string }) => d.direction), groups, mentors };
  }
}
