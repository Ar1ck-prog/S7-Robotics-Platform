import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { todayLocal } from '../common/time';
import { NotificationsService } from '../notifications/notifications.service';
import { Role } from '../users/user.entity';
import { Expense, MentorPayroll, MentorPayScheme, PayrollStatus, PaySchemeType } from './finance.entities';
import { computePayroll, fmtMoney, monthBounds } from './money';
import { monthName } from './billing.service';

const LOCAL = `(l.starts_at AT TIME ZONE 'Asia/Almaty')::date`;

/** Mentor pay from actual lessons and attendance (spec 5.5) + expenses for net profit. */
@Injectable()
export class PayrollService {
  constructor(
    private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /* ---------- schemes ---------- */

  schemes() {
    return this.ds.query(
      `SELECT u.id AS "mentorId", u.full_name AS "mentorName", u.status, s.id, s.type, s.rate::float8 AS rate, s.comment
         FROM users u LEFT JOIN mentor_pay_schemes s ON s.mentor_id = u.id AND s.deleted_at IS NULL
        WHERE u.role = 'MENTOR' AND u.deleted_at IS NULL ORDER BY u.full_name`,
    );
  }

  async saveScheme(actor: Actor, mentorId: string, dto: { type: PaySchemeType; rate: number; comment?: string | null }) {
    if (!Number.isInteger(dto.rate) || dto.rate < 0) throw new BadRequestException('Ставка должна быть целым неотрицательным числом');
    if (dto.type === PaySchemeType.PERCENT && dto.rate > 10_000) throw new BadRequestException('Процент не больше 100');
    const repo = this.ds.getRepository(MentorPayScheme);
    const row = (await repo.findOne({ where: { mentorId } })) ?? repo.create({ mentorId });
    Object.assign(row, { type: dto.type, rate: dto.rate, comment: dto.comment ?? null });
    await repo.save(row);
    await this.audit.log(actor, 'payscheme.save', 'user', mentorId, dto);
    return row;
  }

  /* ---------- facts & calculation ---------- */

  private async facts(mentorId: string, period: string) {
    const { from, to } = monthBounds(period);
    const [f] = await this.ds.query(
      `SELECT count(DISTINCT l.id)::int AS lessons,
              count(a.*) FILTER (WHERE a.status IN ('present','late'))::int AS students
         FROM lessons l JOIN groups g ON g.id = l.group_id
         LEFT JOIN attendance a ON a.lesson_id = l.id
        WHERE l.deleted_at IS NULL AND l.status = 'done' AND COALESCE(l.mentor_id, g.mentor_id) = $1 AND ${LOCAL} BETWEEN $2 AND $3`,
      [mentorId, from, to],
    );
    const [r] = await this.ds.query(
      `SELECT COALESCE(sum(i.amount), 0)::float8 AS revenue FROM invoices i JOIN contracts c ON c.id = i.contract_id JOIN groups g ON g.id = c.group_id
        WHERE i.deleted_at IS NULL AND i.status <> 'cancelled' AND i.period = $2 AND g.mentor_id = $1`,
      [mentorId, period],
    );
    return { lessons: f.lessons as number, students: f.students as number, revenue: r.revenue as number };
  }

  /** Recalculates drafts for every mentor with a scheme; approved and paid rows stay untouched. */
  async calculate(actor: Actor, period: string) {
    const schemes = await this.ds.getRepository(MentorPayScheme).find();
    const repo = this.ds.getRepository(MentorPayroll);
    let updated = 0;
    for (const s of schemes) {
      const existing = await repo.findOne({ where: { mentorId: s.mentorId, period } });
      if (existing && existing.status !== PayrollStatus.DRAFT) continue;
      const f = await this.facts(s.mentorId, period);
      const { base, formula } = computePayroll({ type: s.type, rate: s.rate, ...f });
      const row = existing ?? repo.create({ mentorId: s.mentorId, period, bonus: 0, deduction: 0 });
      Object.assign(row, { ...f, base, total: base + row.bonus - row.deduction, breakdown: { scheme: s.type, rate: s.rate, formula } });
      await repo.save(row);
      updated++;
    }
    await this.audit.log(actor, 'payroll.calculate', 'payroll', null, { period, updated });
    return this.list(period);
  }

  list(period: string) {
    return this.ds.query(
      `SELECT p.id, p.mentor_id AS "mentorId", u.full_name AS "mentorName", p.period::text AS period, p.lessons, p.students,
              p.revenue::float8 AS revenue, p.base::float8 AS base, p.bonus::float8 AS bonus, p.deduction::float8 AS deduction, p.total::float8 AS total,
              p.breakdown, p.status, p.comment, p.approved_at AS "approvedAt", p.paid_at AS "paidAt"
         FROM mentor_payrolls p JOIN users u ON u.id = p.mentor_id
        WHERE p.deleted_at IS NULL AND p.period = $1 ORDER BY u.full_name`,
      [period],
    );
  }

  async update(actor: Actor, id: string, dto: { bonus?: number; deduction?: number; comment?: string | null; status?: PayrollStatus }) {
    const repo = this.ds.getRepository(MentorPayroll);
    const p = await repo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('Начисление не найдено');
    if (p.status === PayrollStatus.PAID && dto.status !== PayrollStatus.APPROVED) throw new BadRequestException('Выплаченное начисление не меняется');
    if ((dto.bonus !== undefined || dto.deduction !== undefined) && p.status !== PayrollStatus.DRAFT)
      throw new BadRequestException('Сначала верните начисление в черновик');
    const bonus = dto.bonus ?? p.bonus;
    const deduction = dto.deduction ?? p.deduction;
    const patch: Partial<MentorPayroll> = { bonus, deduction, total: p.base + bonus - deduction, comment: dto.comment !== undefined ? dto.comment : p.comment };
    if (dto.status && dto.status !== p.status) {
      patch.status = dto.status;
      if (dto.status === PayrollStatus.APPROVED) patch.approvedAt = new Date();
      if (dto.status === PayrollStatus.PAID) patch.paidAt = new Date();
      if (dto.status === PayrollStatus.DRAFT) patch.approvedAt = null;
    }
    await repo.update(id, patch);
    await this.audit.log(actor, 'payroll.update', 'payroll', id, dto);
    if (patch.status === PayrollStatus.APPROVED || patch.status === PayrollStatus.PAID) {
      await this.notifications.notify([p.mentorId], {
        type: 'system',
        title: patch.status === PayrollStatus.PAID ? `Зарплата за ${monthName(p.period)} выплачена` : `Начисление за ${monthName(p.period)} утверждено`,
        body: fmtMoney(patch.total!),
        link: '/mentor/pay',
        dedupKey: `payroll:${id}:${patch.status}`,
      });
    }
    return (await this.list(p.period)).find((r: { id: string }) => r.id === id);
  }

  /** Mentor's own page: scheme, a live estimate for this month and history. */
  async mine(actor: Actor) {
    if (actor.role !== Role.MENTOR) throw new ForbiddenException();
    const scheme = await this.ds.getRepository(MentorPayScheme).findOne({ where: { mentorId: actor.id } });
    const period = `${todayLocal().slice(0, 8)}01`;
    const f = await this.facts(actor.id, period);
    const estimate = scheme ? { period, ...f, ...computePayroll({ type: scheme.type, rate: scheme.rate, ...f }) } : null;
    const history = await this.ds.query(
      `SELECT id, period::text AS period, lessons, students, base::float8 AS base, bonus::float8 AS bonus, deduction::float8 AS deduction, total::float8 AS total,
              breakdown, status, comment, paid_at AS "paidAt"
         FROM mentor_payrolls WHERE mentor_id = $1 AND deleted_at IS NULL AND status <> 'draft' ORDER BY period DESC LIMIT 24`,
      [actor.id],
    );
    return { scheme, estimate, history };
  }

  /* ---------- expenses ---------- */

  expenses(q: { from?: string; to?: string; category?: string }) {
    const params: unknown[] = [q.from ?? '1900-01-01', q.to ?? '2999-12-31'];
    let cond = 'e.deleted_at IS NULL AND e.date BETWEEN $1 AND $2';
    if (q.category) {
      params.push(q.category);
      cond += ` AND e.category = $3`;
    }
    return this.ds.query(
      `SELECT e.id, e.category, e.amount::float8 AS amount, e.date::text AS date, e.comment, u.full_name AS "createdByName", e.created_at AS "createdAt"
         FROM expenses e LEFT JOIN users u ON u.id = e.created_by_id WHERE ${cond} ORDER BY e.date DESC, e.created_at DESC LIMIT 1000`,
      params,
    );
  }

  async saveExpense(actor: Actor, id: string | null, dto: { category: string; amount: number; date: string; comment?: string | null }) {
    if (!Number.isInteger(dto.amount) || dto.amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    const repo = this.ds.getRepository(Expense);
    const row = id ? await repo.findOneOrFail({ where: { id } }) : repo.create({ createdById: actor.id });
    Object.assign(row, { category: dto.category.trim(), amount: dto.amount, date: dto.date, comment: dto.comment ?? null });
    const saved = await repo.save(row);
    await this.audit.log(actor, id ? 'expense.update' : 'expense.create', 'expense', saved.id, dto);
    return saved;
  }

  async removeExpense(actor: Actor, id: string) {
    await this.ds.getRepository(Expense).softDelete(id);
    await this.audit.log(actor, 'expense.delete', 'expense', id);
    return { ok: true };
  }
}
