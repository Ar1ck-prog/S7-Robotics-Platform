import { monthBounds } from '../common/time';
import type { Books } from './money-watch.types';

/** Any read-only query runner: `DataSource.query` in the service, the READ ONLY transaction of the AI data gate in the tool. */
export type RunQuery = (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

export const HISTORY_MONTHS = 3;
const n = (v: unknown) => Number(v ?? 0);

/** YYYY-MM-01 of `period` shifted by `delta` months */
export function shiftMonth(period: string, delta: number) {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/** The books of one month + 3 months of history, sums in tiyn. Only SELECTs. */
export async function loadBooks(q: RunQuery, period: string): Promise<Books> {
  const { from, to } = monthBounds(period);
  const history = Array.from({ length: HISTORY_MONTHS }, (_, i) => shiftMonth(period, -(i + 1)));
  const histFrom = history.at(-1)!;
  const [expenses, invoices, contracts, recalcs, payrolls] = await Promise.all([
    q(
      `SELECT id, category, amount, to_char(date, 'YYYY-MM-DD') AS date, comment
         FROM expenses WHERE deleted_at IS NULL AND date BETWEEN $1 AND $2`,
      [histFrom, to],
    ),
    q(
      `SELECT id, contract_id AS "contractId", to_char(period, 'YYYY-MM-DD') AS period, amount, status::text AS status
         FROM invoices i
        WHERE deleted_at IS NULL
          AND (period = $1 OR EXISTS (SELECT 1 FROM payments p WHERE p.invoice_id = i.id AND p.deleted_at IS NULL AND p.paid_at BETWEEN $2 AND $3))`,
      [from, from, to],
    ),
    q(
      `SELECT c.id, to_char(c.start_date, 'YYYY-MM-DD') AS "startDate",
              to_char(COALESCE(c.terminated_at, c.end_date), 'YYYY-MM-DD') AS "endDate",
              CASE t.type WHEN 'per_lesson' THEN t.price * t.lessons_per_period ELSE t.price END AS "monthlyPrice"
         FROM contracts c JOIN tariffs t ON t.id = c.tariff_id
        WHERE c.deleted_at IS NULL AND c.status <> 'draft' AND c.start_date <= $2
          AND (COALESCE(c.terminated_at, c.end_date) IS NULL OR COALESCE(c.terminated_at, c.end_date) >= $1)`,
      [from, to],
    ),
    q(
      `SELECT id, contract_id AS "contractId", reason::text AS reason, amount, auto,
              to_char(created_at AT TIME ZONE 'Asia/Almaty', 'YYYY-MM-DD') AS date
         FROM recalculations
        WHERE deleted_at IS NULL AND (created_at AT TIME ZONE 'Asia/Almaty')::date BETWEEN $1 AND $2`,
      [from, to],
    ),
    q(
      `SELECT id, mentor_id AS "mentorId", to_char(period, 'YYYY-MM-DD') AS period, total
         FROM mentor_payrolls WHERE deleted_at IS NULL AND period BETWEEN $1 AND $2`,
      [histFrom, from],
    ),
  ]);
  const ids = invoices.map((i) => String(i.id));
  const payments = ids.length
    ? await q(
        `SELECT id, invoice_id AS "invoiceId", amount, to_char(paid_at, 'YYYY-MM-DD') AS "paidAt"
           FROM payments WHERE deleted_at IS NULL AND invoice_id = ANY($1::uuid[])`,
        [ids],
      )
    : [];
  const money = (rows: Record<string, unknown>[]) => rows.map((r) => ({ ...r, amount: n(r.amount) }));
  return {
    period,
    history,
    expenses: money(expenses) as unknown as Books['expenses'],
    invoices: money(invoices) as unknown as Books['invoices'],
    payments: money(payments) as unknown as Books['payments'],
    contracts: contracts.map((c) => ({ ...c, monthlyPrice: n(c.monthlyPrice) })) as unknown as Books['contracts'],
    recalcs: money(recalcs) as unknown as Books['recalcs'],
    payrolls: payrolls.map((p) => ({ ...p, total: n(p.total) })) as unknown as Books['payrolls'],
  };
}

export interface Outflow {
  /** expense category, or «payroll» for mentor salaries */
  category: string;
  kind: 'expense' | 'payroll';
  amount: number;
  /** share of everything that went out this month, 0–1 */
  share: number;
  /** average of the previous months that have data (whole tenge); null = no history */
  average: number | null;
  entries: number;
}

/** Where the money went: expense categories + salaries of the month, with the usual level of the previous months. */
export function outflowsOf(books: Books): Outflow[] {
  const { from, to } = monthBounds(books.period);
  const inMonth = (d: string, m: string) => d >= m && d <= monthBounds(m).to;
  const histMonths = books.history.filter((m) => books.expenses.some((e) => inMonth(e.date, m)));
  const payrollMonths = books.history.filter((m) => books.payrolls.some((p) => p.period === m));
  const avg = (sum: number, months: number) => (months ? Math.round(sum / months / 100) * 100 : null); // an average is an estimate
  const cats = new Map<string, { amount: number; entries: number }>();
  for (const e of books.expenses.filter((x) => x.date >= from && x.date <= to)) {
    const c = cats.get(e.category) ?? { amount: 0, entries: 0 };
    cats.set(e.category, { amount: c.amount + e.amount, entries: c.entries + 1 });
  }
  const payrollNow = books.payrolls.filter((p) => p.period === books.period);
  const payrollTotal = payrollNow.reduce((s, p) => s + p.total, 0);
  const total = [...cats.values()].reduce((s, c) => s + c.amount, 0) + payrollTotal;
  const out: Outflow[] = [...cats].map(([category, c]) => ({
    category,
    kind: 'expense' as const,
    amount: c.amount,
    entries: c.entries,
    share: total ? c.amount / total : 0,
    average: avg(
      books.expenses.filter((e) => e.category === category && histMonths.some((m) => inMonth(e.date, m))).reduce((s, e) => s + e.amount, 0),
      histMonths.length,
    ),
  }));
  if (payrollNow.length || payrollMonths.length) {
    out.push({
      category: 'payroll',
      kind: 'payroll',
      amount: payrollTotal,
      entries: payrollNow.length,
      share: total ? payrollTotal / total : 0,
      average: avg(books.payrolls.filter((p) => payrollMonths.includes(p.period)).reduce((s, p) => s + p.total, 0), payrollMonths.length),
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}
