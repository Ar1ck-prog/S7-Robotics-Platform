import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { monthBounds, todayLocal } from '../common/time';
import { loadEnv } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { loadBooks, outflowsOf, shiftMonth, type Outflow } from './books';
import { describe, detect } from './detectors';
import { MoneyWatchDismissal } from './money-watch.entity';
import type { Books, Finding } from './money-watch.types';

const TREND_MONTHS = 6;
const n = (v: unknown) => Number(v ?? 0);

export { shiftMonth };
export type { Outflow };

export interface MoneyFinding extends Finding {
  /** where to fix it */
  link: string;
  /** one Russian sentence (the assistant and the AI summary use it; the page builds its own text) */
  text: string;
}

export interface MoneyOverview {
  period: string;
  totals: { billed: number; paid: number; expenses: number; payroll: number; outflow: number; profit: number; cash: number };
  /** the month has invoices at all (until billing ran, «unbilled» cannot be judged) */
  billed: boolean;
  outflows: Outflow[];
  trend: { period: string; paid: number; expenses: number; payroll: number }[];
  findings: MoneyFinding[];
  dismissed: (MoneyFinding & { note: string | null; dismissedAt: string })[];
  /** dismissals whose finding no longer shows up (the records were fixed) */
  resolved: number;
}

/**
 * «Куда уходят деньги» — the money watch. Loads the books of a month from the database and runs the detectors
 * (the same pure code the training gym scores), adds where-to-fix links, and hides what the admin already checked.
 * Admin-only, centre-wide (expenses are not split by branch). Nothing here writes to the books.
 */
@Injectable()
export class MoneyWatchService {
  private readonly log = new Logger('MoneyWatch');

  constructor(
    private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  books(period: string): Promise<Books> {
    return loadBooks((sql, params) => this.ds.query(sql, params), period);
  }

  /** Findings of the month with links, dismissed ones removed. */
  async findings(period: string): Promise<{ books: Books; open: MoneyFinding[]; dismissed: MoneyOverview['dismissed']; resolved: number }> {
    const books = await this.books(period);
    const found = detect(books);
    // salaries: the page shows whose (first name only)
    const mentorIds = [...new Set(found.filter((f) => f.type === 'payroll_jump').map((f) => String(f.data.mentorId)))];
    const names: { id: string; fullName: string }[] = mentorIds.length
      ? await this.ds.query(`SELECT id, full_name AS "fullName" FROM users WHERE id = ANY($1::uuid[])`, [mentorIds])
      : [];
    for (const f of found) {
      if (f.type !== 'payroll_jump') continue;
      const name = names
        .find((u) => u.id === f.data.mentorId)
        ?.fullName.trim()
        .split(/\s+/)[0];
      if (name) f.data.mentor = name;
    }
    const all = found.map((f) => this.withLink(f, books));
    const marks = await this.ds.getRepository(MoneyWatchDismissal).find({ where: { period } });
    const byKey = new Map(marks.map((m) => [m.key, m]));
    const keys = new Set(all.map((f) => f.key));
    return {
      books,
      open: all.filter((f) => !byKey.has(f.key)),
      dismissed: all
        .filter((f) => byKey.has(f.key))
        .map((f) => ({ ...f, note: byKey.get(f.key)!.note, dismissedAt: byKey.get(f.key)!.createdAt.toISOString() })),
      resolved: marks.filter((m) => !keys.has(m.key)).length,
    };
  }

  async overview(period: string): Promise<MoneyOverview> {
    const { books, open, dismissed, resolved } = await this.findings(period);
    const { from, to } = monthBounds(period);
    const trendFrom = shiftMonth(period, -(TREND_MONTHS - 1));
    const [[billing], trendRows] = await Promise.all([
      this.ds.query(
        `SELECT COALESCE(sum(amount) FILTER (WHERE status <> 'cancelled'), 0)::float8 AS billed, count(*)::int AS invoices
           FROM invoices WHERE deleted_at IS NULL AND period = $1`,
        [from],
      ),
      this.ds.query(
        `SELECT to_char(m, 'YYYY-MM-DD') AS period,
                (SELECT COALESCE(sum(amount), 0)::float8 FROM payments WHERE deleted_at IS NULL AND paid_at >= m AND paid_at < m + interval '1 month') AS paid,
                (SELECT COALESCE(sum(amount), 0)::float8 FROM expenses WHERE deleted_at IS NULL AND date >= m AND date < m + interval '1 month') AS expenses,
                (SELECT COALESCE(sum(total), 0)::float8 FROM mentor_payrolls WHERE deleted_at IS NULL AND period = m) AS payroll
           FROM generate_series($1::date, $2::date, interval '1 month') AS m ORDER BY m`,
        [trendFrom, from],
      ),
    ]);
    const trend = trendRows.map((r: Record<string, unknown>) => ({
      period: String(r.period),
      paid: n(r.paid),
      expenses: n(r.expenses),
      payroll: n(r.payroll),
    }));
    const now = trend.at(-1) ?? { paid: 0, expenses: 0, payroll: 0 };

    // where the money went: expense categories + salaries, with the usual level of the previous months
    const outflows = outflowsOf(books);
    const outflowTotal = now.expenses + now.payroll;

    return {
      period,
      totals: {
        billed: n(billing.billed),
        paid: now.paid,
        expenses: now.expenses,
        payroll: now.payroll,
        outflow: outflowTotal,
        // accrual basis, as in Reports: billed − salaries − expenses
        profit: n(billing.billed) - now.payroll - now.expenses,
        // cash basis: what came in minus what went out
        cash: now.paid - outflowTotal,
      },
      billed: n(billing.invoices) > 0,
      outflows,
      trend,
      findings: open,
      dismissed,
      resolved,
    };
  }

  async dismiss(actor: Actor, period: string, key: string, note?: string | null) {
    const { open } = await this.findings(period);
    const f = open.find((x) => x.key === key);
    if (!f) throw new NotFoundException('Такой находки в этом месяце нет — обновите страницу');
    const repo = this.ds.getRepository(MoneyWatchDismissal);
    const row = await repo.save(repo.create({ key, type: f.type, period, amount: f.amount, note: note?.trim() || null, createdById: actor.id }));
    await this.audit.log(actor, 'money_watch.dismiss', 'money_watch', row.id, { key, type: f.type, amount: f.amount, note: row.note });
    return { ok: true };
  }

  async restore(actor: Actor, period: string, key: string) {
    const repo = this.ds.getRepository(MoneyWatchDismissal);
    const row = await repo.findOne({ where: { period, key } });
    if (!row) throw new NotFoundException('Отметка не найдена');
    await repo.delete(row.id);
    await this.audit.log(actor, 'money_watch.restore', 'money_watch', row.id, { key });
    return { ok: true };
  }

  /** Every morning: tell the admins about new urgent findings of this month (once per finding). */
  @Cron('30 9 * * *', { timeZone: 'Asia/Almaty' })
  async cronAlerts() {
    if (loadEnv().NODE_ENV === 'test') return;
    await this.alert(`${todayLocal().slice(0, 8)}01`).catch((e) => this.log.error(`alerts: ${(e as Error).message}`));
  }

  async alert(period: string) {
    const { open } = await this.findings(period);
    let sent = 0;
    for (const f of open.filter((x) => x.severity === 'high')) {
      const res = await this.notifications.notifyAdmins({
        type: 'money_watch.finding',
        title: 'Проверьте деньги: найдено расхождение',
        body: f.text,
        link: `/admin/money?period=${period}`,
        dedupKey: `money-watch:${f.key}`,
        data: { key: f.key, type: f.type, amount: f.amount },
      });
      sent += res.length;
    }
    return { sent };
  }

  private withLink(f: Finding, books: Books): MoneyFinding {
    const fin = (invoiceId: string) => {
      const inv = books.invoices.find((i) => i.id === invoiceId);
      return `/admin/finance?period=${inv?.period ?? books.period}&invoice=${invoiceId}`;
    };
    const link = (() => {
      switch (f.type) {
        case 'duplicate_expense':
        case 'expense_spike':
        case 'undocumented_expense':
          return '/admin/expenses';
        case 'duplicate_payment':
          return fin(String(f.data.invoiceId));
        case 'overpayment':
          return fin(f.affectedIds[0]);
        case 'unbilled_contract':
          return `/admin/contracts?contract=${f.affectedIds[0]}`;
        case 'large_manual_credit':
          return `/admin/contracts?contract=${f.data.contractId}`;
        case 'payroll_jump':
          return '/admin/payroll';
      }
    })();
    return { ...f, link, text: describe(f) };
  }
}
