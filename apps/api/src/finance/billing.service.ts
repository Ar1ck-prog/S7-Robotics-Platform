import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor, SYSTEM_ACTOR } from '../common/actor';
import { todayLocal } from '../common/time';
import { normalizePhone } from '../common/phone';
import { loadEnv } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { Role } from '../users/user.entity';
import {
  Contract,
  ContractStatus,
  Discount,
  Invoice,
  InvoiceStatus,
  Payment,
  PaymentReminder,
  Recalculation,
  RecalcReason,
  ReminderKind,
  ReminderStatus,
  Tariff,
  TariffType,
} from './finance.entities';
import { computeInvoice, dueDateFor, fmtMoney, invoiceStatus, lessonPrice, monthBounds, plural, shiftMonth } from './money';
import { isAdminRole } from '../users/user.entity';

const LOCAL = `(l.starts_at AT TIME ZONE 'Asia/Almaty')::date`;
const ddmm = (d: string | Date) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Almaty', day: '2-digit', month: '2-digit' }).format(new Date(d));
const longDate = (d: string) => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const RECALC_LABEL: Record<RecalcReason, string> = {
  excused_absence: 'Пропуск по уважительной причине',
  center_cancel: 'Отмена занятия центром',
  unexcused_absence: 'Пропуск без уважительной причины',
  mid_month: 'Вход в середине месяца',
  transfer: 'Перевод между группами или тарифами',
  manual: 'Корректировка',
};

/** 10:00 Almaty of a local date (reminders never wake people up) */
const at10 = (date: string) => new Date(`${date}T05:00:00Z`);

/**
 * Invoices, recalculations, manual payments and reminders (spec 5.5).
 * Accounting only: no online payments. All money is integer tiyn.
 */
@Injectable()
export class BillingService {
  private readonly log = new Logger('Billing');

  constructor(
    private readonly ds: DataSource,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /* ---------------- generation ---------------- */

  /** Lessons of the child's groups in [from, to] (cancelled included) and the ones on/after `since`. */
  private async lessonsOf(m: EntityManager, studentId: string, groupId: string | null, from: string, to: string, since: string) {
    const rows: { total: number; fromStart: number }[] = await m.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE ${LOCAL} >= $5)::int AS "fromStart"
         FROM lessons l
        WHERE l.deleted_at IS NULL AND ${LOCAL} BETWEEN $2 AND $3
          AND l.group_id IN (
            SELECT e.group_id FROM group_enrollments e
             WHERE e.student_id = $1 AND e.deleted_at IS NULL AND e.start_date <= $3 AND (e.end_date IS NULL OR e.end_date >= $2)
               AND ($4::uuid IS NULL OR e.group_id = $4))`,
      [studentId, from, to, groupId, since],
    );
    return rows[0];
  }

  /**
   * Automatic credits for the previous month by the rules in settings:
   * excused absence → credit, cancelled by the center → credit (always), unexcused → by the rule.
   */
  private async autoRecalcs(m: EntityManager, c: Contract, tariff: Tariff, prevPeriod: string) {
    if (tariff.type === TariffType.PACKAGE) return; // packages count lessons, not months
    const rules = {
      excused: await this.settings.get('recalc.excusedAbsence'),
      unexcused: await this.settings.get('recalc.unexcusedAbsence'),
    };
    const { from, to } = monthBounds(prevPeriod);
    if (c.startDate > to) return;
    const prevInvoice = await m.getRepository(Invoice).findOne({ where: { contractId: c.id, period: prevPeriod } });
    if (!prevInvoice) return; // nothing was billed for that month — nothing to credit
    const per = prevInvoice.breakdown.pricePerLesson;
    const rows: { lessonId: string; startsAt: Date; status: string; attendance: string | null }[] = await m.query(
      `SELECT l.id AS "lessonId", l.starts_at AS "startsAt", l.status, a.status AS attendance
         FROM lessons l
         LEFT JOIN attendance a ON a.lesson_id = l.id AND a.student_id = $1
        WHERE l.deleted_at IS NULL AND ${LOCAL} BETWEEN $2 AND $3 AND ${LOCAL} >= $5
          AND l.group_id IN (SELECT e.group_id FROM group_enrollments e WHERE e.student_id = $1 AND e.deleted_at IS NULL
                              AND e.start_date <= ${LOCAL} AND (e.end_date IS NULL OR e.end_date >= ${LOCAL})
                              AND ($4::uuid IS NULL OR e.group_id = $4))
          AND (l.status = 'cancelled' OR a.status IN ('excused', 'absent'))`,
      [c.studentId, from, to, c.groupId, c.startDate],
    );
    const formula = `${fmtMoney(prevInvoice.breakdown.tariffPrice)} / ${plural(prevInvoice.breakdown.lessonsInPeriod, 'занятие', 'занятия', 'занятий')} = ${fmtMoney(per)}`;
    for (const r of rows) {
      const reason =
        r.status === 'cancelled'
          ? RecalcReason.CENTER_CANCEL
          : r.attendance === 'excused' && rules.excused === 'credit'
            ? RecalcReason.EXCUSED_ABSENCE
            : r.attendance === 'absent' && rules.unexcused === 'credit'
              ? RecalcReason.UNEXCUSED_ABSENCE
              : null;
      if (!reason) continue;
      await m
        .createQueryBuilder()
        .insert()
        .into(Recalculation)
        .values({ contractId: c.id, reason, amount: -per, formula: `Занятие ${ddmm(r.startsAt)} · ${formula}`, lessonId: r.lessonId, auto: true })
        .orIgnore()
        .execute();
    }
  }

  /** Creates the invoice of one contract for a month (idempotent). Returns null when there is nothing to bill. */
  async generateForContract(m: EntityManager, c: Contract, period: string): Promise<Invoice | null> {
    // Serialise billing with manual student payments, including contract activation.
    await m.query('SELECT id FROM students WHERE id=$1 FOR UPDATE', [c.studentId]);
    const { from, to } = monthBounds(period);
    if (c.startDate > to || (c.endDate && c.endDate < from)) return null;
    if (c.status !== ContractStatus.ACTIVE) return null;
    const repo = m.getRepository(Invoice);
    const existing = await repo.findOne({ where: { contractId: c.id, period } });
    if (existing) return null;

    const tariff = await m.getRepository(Tariff).findOneOrFail({ where: { id: c.tariffId }, withDeleted: true });
    const discount = c.discountId ? await m.getRepository(Discount).findOne({ where: { id: c.discountId }, withDeleted: true }) : null;
    const activeDiscount = discount && discount.isActive && (!discount.validTo || discount.validTo >= from) ? discount : null;

    await this.autoRecalcs(m, c, tariff, shiftMonth(period, -1));
    const pending = await m.getRepository(Recalculation).find({ where: { contractId: c.id, invoiceId: IsNull() }, order: { createdAt: 'ASC' } });

    const since = c.startDate > from ? c.startDate : from;
    const counts = await this.lessonsOf(m, c.studentId, c.groupId, from, to, since);
    const firstInvoice = !(await repo.exist({ where: { contractId: c.id } }));
    const { amount, breakdown } = computeInvoice({
      tariff,
      discount: activeDiscount,
      lessonsInPeriod: counts.total,
      lessonsFromStart: counts.total
        ? counts.fromStart
        : Math.max(1, Math.round((tariff.lessonsPerPeriod * (monthBounds(period).days - Number(since.slice(8)) + 1)) / monthBounds(period).days)),
      joinedMidPeriod: firstInvoice && since > from,
      prorate: (await this.settings.get('recalc.midMonthJoin')) === 'prorate',
      recalcs: pending.map((r) => ({ label: RECALC_LABEL[r.reason], formula: r.formula + (r.comment ? ` (${r.comment})` : ''), amount: r.amount })),
    });
    const dueDay = c.paymentDay ?? (await this.settings.get('payments.defaultDueDay'));
    const today = todayLocal();
    const dueDate = dueDateFor(period, dueDay);
    const inv = await repo.save(
      repo.create({
        contractId: c.id,
        parentId: c.parentId,
        studentId: c.studentId,
        period,
        amount,
        paidAmount: 0,
        dueDate,
        status: amount === 0 ? InvoiceStatus.PAID : invoiceStatus(amount, 0, dueDate, today) === 'overdue' ? InvoiceStatus.OVERDUE : InvoiceStatus.UNPAID,
        breakdown,
      }),
    );
    if (pending.length) await m.getRepository(Recalculation).update({ id: In(pending.map((r) => r.id)) }, { invoiceId: inv.id });
    const [registered] = await m.query('SELECT * FROM student_payment_register WHERE student_id=$1 AND period=$2::date AND paid=true AND invoice_id IS NULL FOR UPDATE', [c.studentId, period]);
    if (registered) {
      await m.getRepository(Payment).save(m.getRepository(Payment).create({
        invoiceId: inv.id, parentId: inv.parentId, amount: Number(registered.amount),
        method: registered.method, paidAt: registered.paid_at, createdById: registered.updated_by,
        comment: 'Перенесено из оплаты ученика за месяц',
      }));
      await m.query('UPDATE student_payment_register SET invoice_id=$3 WHERE student_id=$1 AND period=$2::date', [c.studentId, period, inv.id]);
      const refreshed = await this.refresh(m, inv.id);
      if (refreshed.status !== InvoiceStatus.PAID && amount > 0) await this.scheduleReminders(m, refreshed);
      return refreshed;
    }
    if (amount > 0) await this.scheduleReminders(m, inv);
    return inv;
  }

  private async scheduleReminders(m: EntityManager, inv: Invoice) {
    const days = await this.settings.get('payments.reminderDaysBefore');
    const rows: Partial<PaymentReminder>[] = [];
    const due = new Date(`${inv.dueDate}T00:00:00Z`);
    for (const d of days) {
      const date = new Date(due.getTime() - d * 86_400_000).toISOString().slice(0, 10);
      const when = at10(date);
      if (when.getTime() > Date.now()) rows.push({ invoiceId: inv.id, parentId: inv.parentId, remindAt: when, kind: ReminderKind.AUTO });
    }
    if (await this.settings.get('payments.remindOnOverdue')) {
      const next = new Date(due.getTime() + 86_400_000).toISOString().slice(0, 10);
      rows.push({ invoiceId: inv.id, parentId: inv.parentId, remindAt: at10(next), kind: ReminderKind.OVERDUE });
    }
    if (rows.length) await m.getRepository(PaymentReminder).insert(rows);
  }

  /** Invoices for all active contracts of a month. Safe to run twice. */
  async generate(actor: Actor, period: string) {
    if (!/^\d{4}-\d{2}-01$/.test(period)) throw new BadRequestException('Период: ГГГГ-ММ-01');
    const created: Invoice[] = [];
    await this.ds.transaction(async (m) => {
      const contracts = await m.getRepository(Contract).find({ where: { status: ContractStatus.ACTIVE } });
      for (const c of contracts) {
        const inv = await this.generateForContract(m, c, period);
        if (inv) created.push(inv);
      }
    });
    await this.notifyCreated(created);
    await this.audit.log(actor, 'invoices.generate', 'invoice', null, { period, created: created.length });
    return { created: created.length, total: created.reduce((s, i) => s + i.amount, 0) };
  }

  /** Bill one contract for a month (used right after activation). */
  async generateOne(actor: Actor, contractId: string, period: string) {
    const inv = await this.ds.transaction(async (m) => {
      const c = await m.getRepository(Contract).findOneOrFail({ where: { id: contractId } });
      return this.generateForContract(m, c, period);
    });
    if (inv) {
      await this.notifyCreated([inv]);
      await this.audit.log(actor, 'invoices.generate', 'invoice', inv.id, { period, contractId });
    }
    return inv;
  }

  private async notifyCreated(created: Invoice[]) {
    for (const inv of created.filter((i) => i.amount > 0)) {
      const [s] = await this.ds.query(`SELECT full_name AS "fullName" FROM students WHERE id = $1`, [inv.studentId]);
      await this.notifications.notify([inv.parentId], {
        type: 'invoice.created',
        title: `Начисление за ${monthName(inv.period)}: ${fmtMoney(inv.amount)}`,
        body: `${s?.fullName ?? ''} · оплатить до ${longDate(inv.dueDate)}`,
        link: '/parent/payments',
        dedupKey: `invoice:${inv.id}`,
        data: { invoiceId: inv.id },
        external: true,
      });
    }
  }

  /** 1st of every month, 09:00 Almaty: bill the new month automatically. */
  @Cron('0 9 1 * *', { timeZone: 'Asia/Almaty' })
  async cronGenerate() {
    if (loadEnv().NODE_ENV === 'test') return;
    await this.generate(SYSTEM_ACTOR, `${todayLocal().slice(0, 8)}01`).catch((e) => this.log.error(`generate: ${(e as Error).message}`));
  }

  /* ---------------- reading ---------------- */

  private invoiceSelect(where: string) {
    return `SELECT i.id, i.contract_id AS "contractId", i.period::text AS period, i.amount::bigint::float8 AS amount, i.paid_amount::float8 AS "paidAmount",
                   i.due_date::text AS "dueDate", i.status, i.breakdown, i.created_at AS "createdAt",
                   i.student_id AS "studentId", s.full_name AS "studentName", i.parent_id AS "parentId", p.full_name AS "parentName", p.phone AS "parentPhone",
                   c.number AS "contractNumber", b.id AS "branchId", b.name AS "branchName"
              FROM invoices i JOIN students s ON s.id = i.student_id JOIN users p ON p.id = i.parent_id JOIN contracts c ON c.id = i.contract_id
              LEFT JOIN branches b ON b.id = s.branch_id
             WHERE i.deleted_at IS NULL AND ${where}`;
  }

  async list(q: { period?: string; status?: InvoiceStatus; q?: string; parentId?: string; studentId?: string; branchId?: string }) {
    const params: unknown[] = [];
    const cond: string[] = ['TRUE'];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      cond.push(sql.replace('?', `$${params.length}`));
    };
    if (q.period) add('i.period = ?', q.period);
    if (q.status === InvoiceStatus.UNPAID) cond.push(`i.status IN ('unpaid','partial','overdue')`);
    else if (q.status) add('i.status = ?', q.status);
    if (q.parentId) add('i.parent_id = ?', q.parentId);
    if (q.studentId) add('i.student_id = ?', q.studentId);
    if (q.branchId) add('s.branch_id = ?', q.branchId);
    if (q.q?.trim()) {
      params.push(`%${q.q.trim()}%`);
      const n = params.length;
      cond.push(`(s.full_name ILIKE $${n} OR p.full_name ILIKE $${n} OR p.phone LIKE $${n})`);
    }
    const items = await this.ds.query(`${this.invoiceSelect(cond.join(' AND '))} ORDER BY i.status = 'paid', i.due_date, s.full_name LIMIT 1000`, params);
    const summary = items.reduce(
      (s: { billed: number; paid: number; debt: number; overdue: number }, i: { amount: number; paidAmount: number; status: string }) => {
        if (i.status === 'cancelled') return s;
        s.billed += i.amount;
        s.paid += i.paidAmount;
        s.debt += Math.max(0, i.amount - i.paidAmount);
        if (i.status === 'overdue') s.overdue += i.amount - i.paidAmount;
        return s;
      },
      { billed: 0, paid: 0, debt: 0, overdue: 0 },
    );
    return { items, summary };
  }

  /** Open invoices of a CRM parent. This never calls Kaspi or exposes data outside the admin session. */
  async paymentCandidates(phone: string) {
    const normalized = normalizePhone(phone);
    if (!normalized) throw new BadRequestException('Укажите корректный номер телефона Казахстана');
    const items = await this.ds
      .createQueryBuilder()
      .select('i.id', 'invoiceId')
      .addSelect('i.student_id', 'studentId')
      .addSelect('s.full_name', 'studentName')
      .addSelect('i.parent_id', 'parentId')
      .addSelect('p.full_name', 'parentName')
      .addSelect('p.phone', 'parentPhone')
      .addSelect('i.period::text', 'period')
      .addSelect('i.amount::float8', 'amount')
      .addSelect('i.paid_amount::float8', 'paidAmount')
      .addSelect('(i.amount - i.paid_amount)::float8', 'balance')
      .addSelect('i.due_date::text', 'dueDate')
      .addSelect('i.status', 'status')
      .from(Invoice, 'i')
      .innerJoin('users', 'p', 'p.id = i.parent_id')
      .innerJoin('students', 's', 's.id = i.student_id')
      .where('p.phone = :phone', { phone: normalized })
      .andWhere('i.deleted_at IS NULL')
      .andWhere('i.status <> :cancelled', { cancelled: InvoiceStatus.CANCELLED })
      .andWhere('i.paid_amount < i.amount')
      .orderBy('i.due_date', 'ASC')
      .addOrderBy('s.full_name', 'ASC')
      .getRawMany();
    return items.map((i) => ({ ...i, amount: Number(i.amount), paidAmount: Number(i.paidAmount), balance: Number(i.balance) }));
  }

  async get(actor: Actor, id: string) {
    const [inv] = await this.ds.query(this.invoiceSelect('i.id = $1'), [id]);
    if (!inv) throw new NotFoundException('Начисление не найдено');
    if (actor.role === Role.PARENT && inv.parentId !== actor.id) throw new ForbiddenException();
    if (actor.role === Role.MENTOR) throw new ForbiddenException();
    const payments = await this.ds.query(
      `SELECT p.id, p.amount::float8 AS amount, p.method, p.paid_at::text AS "paidAt", p.comment, u.full_name AS "createdByName", p.created_at AS "createdAt"
         FROM payments p LEFT JOIN users u ON u.id = p.created_by_id WHERE p.invoice_id = $1 AND p.deleted_at IS NULL ORDER BY p.paid_at, p.created_at`,
      [id],
    );
    const recalcs = await this.ds.query(
      `SELECT id, reason, amount::float8 AS amount, formula, comment, auto, created_at AS "createdAt" FROM recalculations WHERE invoice_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
      [id],
    );
    const reminders =
      isAdminRole(actor.role)
        ? await this.ds.query(
            `SELECT id, remind_at AS "remindAt", kind, status, text, sent_at AS "sentAt" FROM payment_reminders WHERE invoice_id = $1 AND deleted_at IS NULL ORDER BY remind_at`,
            [id],
          )
        : [];
    return { ...inv, payments, recalcs, reminders };
  }

  /** Parent cabinet: invoices of own children, payments, contracts and the nearest due amount. */
  async mine(actor: Actor) {
    const { items } = await this.list({ parentId: actor.id });
    const open = items.filter((i: { status: string }) => ['unpaid', 'partial', 'overdue'].includes(i.status));
    const payments = await this.ds.query(
      `SELECT p.id, p.amount::float8 AS amount, p.method, p.paid_at::text AS "paidAt", i.period::text AS period, s.full_name AS "studentName"
         FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN students s ON s.id = i.student_id
        WHERE p.parent_id = $1 AND p.deleted_at IS NULL ORDER BY p.paid_at DESC LIMIT 50`,
      [actor.id],
    );
    const contracts = await this.ds.query(
      `SELECT c.id, c.number, c.status, c.start_date::text AS "startDate", c.end_date::text AS "endDate", s.full_name AS "studentName", t.name AS "tariffName",
              (c.pdf_key IS NOT NULL OR c.status <> 'draft') AS "hasPdf"
         FROM contracts c JOIN students s ON s.id = c.student_id JOIN tariffs t ON t.id = c.tariff_id
        WHERE c.parent_id = $1 AND c.deleted_at IS NULL AND c.status <> 'draft' ORDER BY c.start_date DESC`,
      [actor.id],
    );
    const due = open.reduce((s: number, i: { amount: number; paidAmount: number }) => s + i.amount - i.paidAmount, 0);
    const nearest = [...open].sort((a: { dueDate: string }, b: { dueDate: string }) => a.dueDate.localeCompare(b.dueDate))[0] ?? null;
    return {
      invoices: items,
      payments,
      contracts,
      due,
      nearestDueDate: nearest?.dueDate ?? null,
      overdue: open.some((i: { status: string }) => i.status === 'overdue'),
    };
  }

  /* ---------------- payments ---------------- */

  private async refresh(m: EntityManager, invoiceId: string) {
    const inv = await m.getRepository(Invoice).findOneOrFail({ where: { id: invoiceId } });
    const [{ paid }] = await m.query(`SELECT COALESCE(sum(amount), 0)::float8 AS paid FROM payments WHERE invoice_id = $1 AND deleted_at IS NULL`, [invoiceId]);
    const status =
      inv.status === InvoiceStatus.CANCELLED ? InvoiceStatus.CANCELLED : (invoiceStatus(inv.amount, paid, inv.dueDate, todayLocal()) as InvoiceStatus);
    await m.getRepository(Invoice).update(invoiceId, { paidAmount: paid, status });
    if (status === InvoiceStatus.PAID || status === InvoiceStatus.CANCELLED) {
      // paid → pending reminders for this invoice are cancelled automatically
      await m.getRepository(PaymentReminder).update({ invoiceId, status: ReminderStatus.PENDING }, { status: ReminderStatus.CANCELLED });
    }
    return { ...inv, paidAmount: paid, status };
  }

  private async kaspiComment(m: EntityManager, studentId: string, note?: string) {
    const student = await m
      .createQueryBuilder()
      .select('s.full_name', 'fullName')
      .from('students', 's')
      .where('s.id = :studentId', { studentId })

      .getRawOne<{ fullName: string }>();
    const label = student?.fullName ? `Ученик: ${student.fullName}` : 'Оплата Kaspi';
    return [label, note?.trim()].filter(Boolean).join(' · ').slice(0, 500);
  }

  async addPayment(actor: Actor, invoiceId: string, dto: { amount: number; method: string; paidAt?: string; comment?: string }) {
    if (!Number.isInteger(dto.amount) || dto.amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    const inv = await this.ds.transaction(async (m) => {
      const inv = await m.getRepository(Invoice).findOne({ where: { id: invoiceId }, lock: { mode: 'pessimistic_write' } });
      if (!inv) throw new NotFoundException('Начисление не найдено');
      if (inv.status === InvoiceStatus.CANCELLED) throw new BadRequestException('Начисление отменено');
      const comment = dto.method === 'Kaspi-перевод' ? await this.kaspiComment(m, inv.studentId, dto.comment) : (dto.comment ?? null);

      const p = await m.getRepository(Payment).save(
        m.getRepository(Payment).create({
          invoiceId,
          parentId: inv.parentId,
          amount: dto.amount,
          method: dto.method,
          paidAt: dto.paidAt ?? todayLocal(),
          comment,
          createdById: actor.id,
        }),
      );
      await this.audit.log(actor, 'payment.create', 'invoice', invoiceId, { paymentId: p.id, amount: dto.amount, method: dto.method }, m);
      return this.refresh(m, invoiceId);
    });
    await this.notifications.notify([inv.parentId], {
      type: 'payment.received',
      title: `Оплата получена: ${fmtMoney(dto.amount)}`,
      body:
        inv.status === InvoiceStatus.PAID
          ? `Начисление за ${monthName(inv.period)} оплачено полностью. Спасибо!`
          : `Осталось оплатить ${fmtMoney(inv.amount - inv.paidAmount)}`,
      link: '/parent/payments',
      data: { invoiceId },
    });
    return this.get(actor, invoiceId);
  }

  /** Records the same per-student amount for selected invoices atomically. */
  async addBulkPayments(actor: Actor, dto: { invoiceIds: string[]; amount: number; method: string; paidAt?: string; comment?: string }) {
    if (!Array.isArray(dto.invoiceIds) || dto.invoiceIds.length === 0) throw new BadRequestException('Выберите хотя бы одного ученика');
    if (!Number.isInteger(dto.amount) || dto.amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    const ids = [...new Set(dto.invoiceIds)];
    const result = await this.ds.transaction(async (m) => {
      const saved: { invoiceId: string; amount: number; parentId: string; status: InvoiceStatus }[] = [];
      for (const invoiceId of ids) {
        const inv = await m.getRepository(Invoice).findOne({ where: { id: invoiceId }, lock: { mode: 'pessimistic_write' } });
        if (!inv) throw new NotFoundException('Одно из начислений не найдено');
        if (inv.status === InvoiceStatus.CANCELLED) throw new BadRequestException('Нельзя оплатить отменённое начисление');
        const balance = Math.max(0, Number(inv.amount) - Number(inv.paidAmount));
        if (dto.amount > balance) throw new BadRequestException('Сумма превышает остаток по одному из начислений');
        const comment = dto.method === 'Kaspi-перевод' ? await this.kaspiComment(m, inv.studentId, dto.comment) : (dto.comment ?? null);
        const p = await m.getRepository(Payment).save(m.getRepository(Payment).create({ invoiceId, parentId: inv.parentId, amount: dto.amount, method: dto.method, paidAt: dto.paidAt ?? todayLocal(), comment, createdById: actor.id }));
        const refreshed = await this.refresh(m, invoiceId);
        await this.audit.log(actor, 'payment.create', 'invoice', invoiceId, { paymentId: p.id, amount: dto.amount, method: dto.method, bulk: true }, m);
        saved.push({ invoiceId, amount: dto.amount, parentId: inv.parentId, status: refreshed.status });
      }
      return saved;
    });
    for (const item of result) await this.notifications.notify([item.parentId], { type: 'payment.received', title: 'Оплата получена: ' + fmtMoney(item.amount), body: item.status === InvoiceStatus.PAID ? 'Начисление оплачено полностью. Спасибо!' : 'Оплата внесена. Остаток указан в кабинете.', link: '/parent/payments', data: { invoiceId: item.invoiceId } });
    return { processed: result.length, total: result.reduce((sum, x) => sum + x.amount, 0) };
  }
  async removePayment(actor: Actor, paymentId: string) {
    const p = await this.ds.getRepository(Payment).findOne({ where: { id: paymentId } });
    if (!p) throw new NotFoundException('Оплата не найдена');
    await this.ds.transaction(async (m) => {
      await m.getRepository(Payment).softDelete(paymentId);
      await this.refresh(m, p.invoiceId);
      await this.audit.log(actor, 'payment.delete', 'invoice', p.invoiceId, { paymentId, amount: p.amount }, m);
    });
    return this.get(actor, p.invoiceId);
  }

  /* ---------------- manual corrections ---------------- */

  /** Admin correction (e.g. transfer difference). Applied to an open invoice immediately, or waits for the next one. */
  async addRecalc(actor: Actor, dto: { invoiceId?: string; contractId?: string; reason: RecalcReason; amount: number; comment?: string }) {
    if (!Number.isInteger(dto.amount) || dto.amount === 0) throw new BadRequestException('Укажите сумму');
    return this.ds.transaction(async (m) => {
      let contractId = dto.contractId;
      let inv: Invoice | null = null;
      if (dto.invoiceId) {
        inv = await m.getRepository(Invoice).findOne({ where: { id: dto.invoiceId }, lock: { mode: 'pessimistic_write' } });
        if (!inv) throw new NotFoundException('Начисление не найдено');
        if (inv.status === InvoiceStatus.CANCELLED) throw new BadRequestException('Начисление отменено');
        contractId = inv.contractId;
      }
      if (!contractId) throw new BadRequestException('Укажите договор или начисление');
      const formula = `${RECALC_LABEL[dto.reason]}: ${dto.amount > 0 ? '+' : '−'}${fmtMoney(Math.abs(dto.amount))}`;
      const r = await m.getRepository(Recalculation).save(
        m.getRepository(Recalculation).create({
          contractId,
          invoiceId: inv?.id ?? null,
          reason: dto.reason,
          amount: dto.amount,
          formula,
          comment: dto.comment ?? null,
          createdById: actor.id,
        }),
      );
      if (inv) {
        const amount = Math.max(0, inv.amount + dto.amount);
        const breakdown = {
          ...inv.breakdown,
          recalcTotal: inv.breakdown.recalcTotal + dto.amount,
          lines: [...inv.breakdown.lines, { label: RECALC_LABEL[dto.reason], formula: formula + (dto.comment ? ` (${dto.comment})` : ''), amount: dto.amount }],
        };
        await m.getRepository(Invoice).update(inv.id, { amount, breakdown });
        await this.refresh(m, inv.id);
      }
      await this.audit.log(actor, 'recalc.create', 'invoice', inv?.id ?? null, { contractId, amount: dto.amount, reason: dto.reason }, m);
      return r;
    });
  }

  async cancelInvoice(actor: Actor, id: string, reason?: string) {
    await this.ds.transaction(async (m) => {
      const inv = await m.getRepository(Invoice).findOne({ where: { id } });
      if (!inv) throw new NotFoundException();
      if (inv.paidAmount > 0) throw new BadRequestException('По начислению есть оплаты — сначала удалите их');
      await m.getRepository(Invoice).update(id, { status: InvoiceStatus.CANCELLED });
      await m.getRepository(Recalculation).update({ invoiceId: id }, { invoiceId: null }); // credits go to the next invoice
      await this.refresh(m, id);
      await this.audit.log(actor, 'invoice.cancel', 'invoice', id, { reason }, m);
    });
    return { ok: true };
  }

  /* ---------------- reminders ---------------- */

  async addReminder(actor: Actor, dto: { invoiceId?: string; parentId?: string; remindAt: string; text?: string }) {
    let parentId = dto.parentId;
    if (dto.invoiceId) {
      const inv = await this.ds.getRepository(Invoice).findOne({ where: { id: dto.invoiceId } });
      if (!inv) throw new NotFoundException('Начисление не найдено');
      parentId = inv.parentId;
    }
    if (!parentId) throw new BadRequestException('Укажите родителя или начисление');
    const r = await this.ds.getRepository(PaymentReminder).save(
      this.ds.getRepository(PaymentReminder).create({
        invoiceId: dto.invoiceId ?? null,
        parentId,
        remindAt: new Date(dto.remindAt),
        kind: ReminderKind.MANUAL,
        text: dto.text ?? null,
        createdById: actor.id,
      }),
    );
    await this.audit.log(actor, 'reminder.create', 'payment_reminder', r.id, { parentId, remindAt: dto.remindAt });
    if (r.remindAt.getTime() <= Date.now()) await this.runReminders();
    return r;
  }

  async cancelReminder(actor: Actor, id: string) {
    await this.ds.getRepository(PaymentReminder).update({ id, status: ReminderStatus.PENDING }, { status: ReminderStatus.CANCELLED });
    await this.audit.log(actor, 'reminder.cancel', 'payment_reminder', id);
    return { ok: true };
  }

  /** Sends due reminders. Paid or cancelled invoices are skipped (and their reminders cancelled). */
  async runReminders() {
    const due = await this.ds.getRepository(PaymentReminder).find({ where: { status: ReminderStatus.PENDING }, order: { remindAt: 'ASC' }, take: 500 });
    let sent = 0;
    for (const r of due.filter((x) => x.remindAt.getTime() <= Date.now())) {
      const inv = r.invoiceId ? await this.ds.getRepository(Invoice).findOne({ where: { id: r.invoiceId } }) : null;
      if (inv && (inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.CANCELLED)) {
        await this.ds.getRepository(PaymentReminder).update(r.id, { status: ReminderStatus.CANCELLED });
        continue;
      }
      const [s] = inv ? await this.ds.query(`SELECT full_name AS "fullName" FROM students WHERE id = $1`, [inv.studentId]) : [null];
      const left = inv ? fmtMoney(inv.amount - inv.paidAmount) : '';
      const overdue = r.kind === ReminderKind.OVERDUE;
      await this.notifications.notify([r.parentId], {
        type: overdue ? 'payment.overdue' : 'payment.reminder',
        title: overdue ? `Оплата просрочена: ${left}` : inv ? `К оплате до ${longDate(inv.dueDate)} — ${left}` : 'Напоминание об оплате',
        body: r.text ?? (inv ? `${s?.fullName ?? ''} · ${monthName(inv.period)}` : null),
        link: '/parent/payments',
        dedupKey: `reminder:${r.id}`,
        data: { invoiceId: r.invoiceId },
        external: true,
      });
      await this.ds.getRepository(PaymentReminder).update(r.id, { status: ReminderStatus.SENT, sentAt: new Date() });
      sent++;
    }
    return { sent };
  }

  /** Marks invoices overdue after the due date. */
  async runOverdue() {
    const rows: { id: string }[] = await this.ds.query(
      `UPDATE invoices SET status = 'overdue', updated_at = now()
        WHERE deleted_at IS NULL AND status IN ('unpaid','partial') AND due_date < $1 RETURNING id`,
      [todayLocal()],
    );
    return { overdue: rows.length };
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async cronReminders() {
    if (loadEnv().NODE_ENV === 'test') return;
    await this.runOverdue().catch((e) => this.log.error(`overdue: ${(e as Error).message}`));
    await this.runReminders().catch((e) => this.log.error(`reminders: ${(e as Error).message}`));
  }

  /** Price of one lesson for a contract right now (shown when creating corrections). */
  async lessonPriceOf(contractId: string) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id: contractId } });
    const t = await this.ds.getRepository(Tariff).findOneOrFail({ where: { id: c.tariffId }, withDeleted: true });
    const period = `${todayLocal().slice(0, 8)}01`;
    const { from, to } = monthBounds(period);
    const n = await this.lessonsOf(this.ds.manager, c.studentId, c.groupId, from, to, from);
    return { price: lessonPrice(t, n.total), lessons: n.total || t.lessonsPerPeriod };
  }
}

export function monthName(period: string) {
  return new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${period}T00:00:00Z`)).replace(' г.', '');
}
