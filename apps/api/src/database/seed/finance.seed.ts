import type { DataSource } from 'typeorm';
import type { AuditService } from '../../audit/audit.service';
import type { Actor } from '../../common/actor';
import { BillingService } from '../../finance/billing.service';
import {
  Contract,
  ContractStatus,
  Discount,
  DiscountKind,
  DiscountReason,
  Expense,
  Invoice,
  InvoiceStatus,
  MentorPayroll,
  MentorPayScheme,
  Payment,
  PayrollStatus,
  PaySchemeType,
  Tariff,
  TariffType,
} from '../../finance/finance.entities';
import { invoiceStatus, shiftMonth } from '../../finance/money';
import { PayrollService } from '../../finance/payroll.service';
import type { NotificationsService } from '../../notifications/notifications.service';
import { SETTINGS_DEFAULTS, type SettingsKey } from '../../settings/settings.defaults';
import type { SettingsService } from '../../settings/settings.service';
import type { SeedContext } from './seed-context';

const T = (tenge: number) => tenge * 100;

/**
 * Price list, contracts for every enrolled child, 3 months of invoices built by the real billing code
 * (credits for the holiday and excused absences included), payments with a few debts, mentor pay and expenses.
 */
export async function seedFinance(ctx: SeedContext) {
  const { ds, r } = ctx;
  const admin = ctx.admins[0];
  const actor: Actor = { id: admin.id, role: admin.role, fullName: admin.fullName, phone: admin.phone };

  // the services only touch the database through the manager we hand them
  const settings = { get: async (k: SettingsKey) => SETTINGS_DEFAULTS[k] } as unknown as SettingsService;
  const notifications = { notify: async () => undefined, notifyAdmins: async () => undefined } as unknown as NotificationsService;
  const audit = { log: async () => undefined } as unknown as AuditService;
  const billing = new BillingService(ds as unknown as DataSource, settings, notifications, audit);
  const payroll = new PayrollService(ds as unknown as DataSource, audit, notifications);

  /* price list */
  const [a, b, ard] = ctx.courses;
  const tariffs = await ds.getRepository(Tariff).save([
    {
      name: 'LEGO A · 8 занятий в месяц',
      courseId: a.id,
      type: TariffType.MONTHLY,
      price: T(25_000),
      lessonsPerPeriod: 8,
      description: 'Два занятия в неделю по 60 минут',
    },
    {
      name: 'LEGO A · 4 занятия в месяц',
      courseId: a.id,
      type: TariffType.MONTHLY,
      price: T(15_000),
      lessonsPerPeriod: 4,
      description: 'Одно занятие в неделю, 90 минут',
    },
    {
      name: 'LEGO B · 8 занятий в месяц',
      courseId: b.id,
      type: TariffType.MONTHLY,
      price: T(30_000),
      lessonsPerPeriod: 8,
      description: 'SPIKE Prime, два занятия по 90 минут',
    },
    {
      name: 'Arduino · 8 занятий в месяц',
      courseId: ard.id,
      type: TariffType.MONTHLY,
      price: T(35_000),
      lessonsPerPeriod: 8,
      description: 'Электроника и C++',
    },
    {
      name: 'Arduino · 4 занятия по 2 часа',
      courseId: ard.id,
      type: TariffType.MONTHLY,
      price: T(22_000),
      lessonsPerPeriod: 4,
      description: 'Субботняя группа',
    },
    {
      name: 'Разовое занятие',
      courseId: null,
      type: TariffType.PER_LESSON,
      price: T(4_000),
      lessonsPerPeriod: 1,
      description: 'Для отработок и пробных занятий',
    },
  ]);
  const tariffOfGroup = new Map<string, Tariff>(ctx.groups.map((g, i) => [g.id, tariffs[[0, 1, 2, 2, 3, 4][i]]]));

  const [sibling, largeFamily] = await ds.getRepository(Discount).save([
    { name: 'Брат или сестра', kind: DiscountKind.PERCENT, value: 10, reason: DiscountReason.SIBLING },
    { name: 'Многодетная семья', kind: DiscountKind.PERCENT, value: 15, reason: DiscountReason.LARGE_FAMILY },
    { name: 'Промо: −5 000 ₸ на первый месяц', kind: DiscountKind.AMOUNT, value: T(5_000), reason: DiscountReason.PROMO, isActive: false },
  ]);

  /* contracts: every enrolled (non-trial) child */
  const year = ctx.today.slice(0, 4);
  const enrollments: { studentId: string; groupId: string; startDate: string }[] = await ds.query(
    `SELECT e.student_id AS "studentId", e.group_id AS "groupId", e.start_date::text AS "startDate"
       FROM group_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.deleted_at IS NULL AND e.end_date IS NULL AND s.status = 'active'`,
  );
  const byStudent = new Map(enrollments.map((e) => [e.studentId, e]));
  const contracts: Contract[] = [];
  let n = 0;
  for (const [i, s] of ctx.students.entries()) {
    const e = byStudent.get(s.id);
    if (!e) continue;
    n++;
    const start = e.startDate;
    // one contract ends soon (attention list), the rest run for a school year
    const end = n === 3 ? addDays(ctx.today, 9) : `${Number(start.slice(0, 4)) + 1}-05-31`;
    contracts.push(
      ds.getRepository(Contract).create({
        number: `S7-${year}-${String(n).padStart(4, '0')}`,
        parentId: ctx.primaryParent.get(s.id)!,
        studentId: s.id,
        tariffId: tariffOfGroup.get(e.groupId)!.id,
        discountId: i >= 35 ? sibling.id : i === 6 || i === 12 ? largeFamily.id : null,
        groupId: e.groupId,
        startDate: start,
        endDate: end,
        status: ContractStatus.ACTIVE,
        signedAt: start,
        createdById: admin.id,
      }),
    );
  }
  await ds.getRepository(Contract).save(contracts);

  /* invoices month by month with the real billing code */
  const current = `${ctx.today.slice(0, 8)}01`;
  const periods = [shiftMonth(current, -2), shiftMonth(current, -1), current];
  for (const period of periods) {
    for (const c of contracts) await billing.generateForContract(ds, c, period);
  }

  /* payments: old months mostly paid, a few debts; the current month — about half paid so far */
  const invoices = await ds.getRepository(Invoice).find({ order: { period: 'ASC' } });
  const methods = SETTINGS_DEFAULTS['payments.methods'];
  const debtors = new Set(contracts.filter((_, i) => i % 9 === 4).map((c) => c.id));
  const payments: Partial<Payment>[] = [];
  for (const inv of invoices) {
    if (inv.amount === 0) continue;
    const isCurrent = inv.period === current;
    let paid = 0;
    if (debtors.has(inv.contractId)) paid = inv.period === periods[0] ? inv.amount : isCurrent ? 0 : Math.round(inv.amount / 2 / 100) * 100;
    else if (isCurrent) paid = r.chance(0.5) ? inv.amount : 0;
    else paid = inv.amount;
    if (!paid) continue;
    const day = Math.min(Number(inv.dueDate.slice(8)), 28) - r.int(0, 6);
    const paidAt = `${inv.period.slice(0, 8)}${String(Math.max(1, day)).padStart(2, '0')}`;
    payments.push({
      invoiceId: inv.id,
      parentId: inv.parentId,
      amount: paid,
      method: r.pick(methods),
      paidAt: paidAt > ctx.today ? ctx.today : paidAt,
      comment: paid < inv.amount ? 'Остаток обещали внести на следующей неделе' : null,
      createdById: admin.id,
    });
    inv.paidAmount = paid;
  }
  await ds.getRepository(Payment).insert(payments);
  for (const inv of invoices) {
    const status = invoiceStatus(inv.amount, inv.paidAmount, inv.dueDate, ctx.today) as InvoiceStatus;
    await ds.getRepository(Invoice).update(inv.id, { paidAmount: inv.paidAmount, status });
  }
  // reminders that would already have fired: sent for open invoices, cancelled for paid ones
  await ds.query(
    `UPDATE payment_reminders pr SET status = CASE WHEN i.status IN ('paid','cancelled') THEN 'cancelled'::reminder_status ELSE 'sent'::reminder_status END,
            sent_at = CASE WHEN i.status IN ('paid','cancelled') THEN NULL ELSE pr.remind_at END
       FROM invoices i WHERE i.id = pr.invoice_id AND pr.status = 'pending' AND (pr.remind_at < now() OR i.status = 'paid')`,
  );

  /* mentor pay: one mentor per scheme type, last month approved, the month before paid */
  const [m1, m2, m3, m4] = ctx.mentors;
  await ds.getRepository(MentorPayScheme).save([
    { mentorId: m1.id, type: PaySchemeType.PER_LESSON, rate: T(5_000), comment: 'За проведённое занятие' },
    { mentorId: m2.id, type: PaySchemeType.PER_STUDENT, rate: T(900), comment: 'За каждого ребёнка на занятии' },
    { mentorId: m3.id, type: PaySchemeType.SALARY, rate: T(250_000), comment: 'Оклад, полная ставка' },
    { mentorId: m4.id, type: PaySchemeType.PERCENT, rate: 3000, comment: '30 % от начислений своих групп' },
  ]);
  await payroll.calculate(actor, periods[0]);
  await payroll.calculate(actor, periods[1]);
  await payroll.calculate(actor, current);
  const rows = await ds.getRepository(MentorPayroll).find();
  for (const p of rows) {
    if (p.period === periods[0]) await ds.getRepository(MentorPayroll).update(p.id, { status: PayrollStatus.PAID, approvedAt: new Date(), paidAt: new Date() });
    if (p.period === periods[1]) {
      const bonus = p.mentorId === m1.id ? T(15_000) : 0;
      await ds.getRepository(MentorPayroll).update(p.id, {
        status: PayrollStatus.APPROVED,
        approvedAt: new Date(),
        bonus,
        total: p.base + bonus,
        comment: bonus ? 'Премия за подготовку к соревнованиям' : null,
      });
    }
  }

  /* expenses */
  const expenses: Partial<Expense>[] = [];
  for (const period of periods) {
    const d = (day: number) => `${period.slice(0, 8)}${String(day).padStart(2, '0')}`;
    const add = (category: string, tenge: number, day: number, comment: string | null) => {
      if (d(day) <= ctx.today) expenses.push({ category, amount: T(tenge), date: d(day), comment, createdById: admin.id });
    };
    add('Аренда', 450_000, 1, 'Помещение, 2 кабинета');
    add('Коммунальные', r.int(38, 55) * 1000, 5, 'Свет, вода, интернет');
    add('Реклама', r.int(4, 9) * 10_000, 3, 'Instagram, таргет');
    add('Расходники', r.int(12, 30) * 1000, 12, 'Батарейки, провода, стяжки');
    add('Налоги', r.int(60, 90) * 1000, 20, 'Упрощёнка');
  }
  expenses.push({
    category: 'Оборудование и наборы',
    amount: T(380_000),
    date: addDays(ctx.today, -40),
    comment: '2 набора SPIKE Prime',
    createdById: admin.id,
  });
  await ds.getRepository(Expense).insert(expenses);
}

function addDays(d: string, days: number) {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}
