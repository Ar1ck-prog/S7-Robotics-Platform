import { daysBetween, monthBounds } from '../common/time';
import { type Books, type BookExpense, type BookPayment, type Finding, type FindingType, type Severity, findingKey } from './money-watch.types';
import { tenge } from '../common/money-format';

/**
 * Thresholds of the money watch, tiyn where it is money. They are tuned on the training gym
 * (`npm run ai:gym`): every rule must keep precision on clean books and on the distractors
 * (monthly rent, split payments, small goodwill credits, the usual ±15 % wobble of bills and salaries).
 */
export const RULES = {
  /** the same sum in the same category (or on the same invoice) this many days apart is a double entry */
  duplicateWindowDays: 3,
  /** a category spent more than ratio × its usual month … */
  spikeRatio: 2,
  /** … and at least this much above it */
  spikeMinDelta: 2_000_000,
  /** a category with no history needs at least this much in one month to be news */
  spikeNewCategoryMin: 5_000_000,
  /** months of expense history needed before spikes are judged at all */
  minHistoryMonths: 2,
  /** a manual credit to a family is large from this sum … */
  creditMin: 1_000_000,
  /** … or from this share of the monthly price */
  creditShareOfPrice: 0.5,
  payrollRatio: 1.5,
  payrollMinDelta: 3_000_000,
  /** a big expense with no comment and no monthly pattern */
  undocumentedMin: 5_000_000,
  /** a double expense from this sum is urgent */
  highAmount: 5_000_000,
  /** paid this much over the bill before it counts (rounding of cash) */
  overpaidMin: 100,
};

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
const blank = (s: string | null | undefined) => !s || !s.trim();

/** Chains items of the same group whose dates are at most `window` days apart: 1st, 2nd, 3rd → one cluster. */
function clusters<T>(items: T[], date: (x: T) => string, window: number): T[][] {
  const sorted = [...items].sort((a, b) => date(a).localeCompare(date(b)));
  const out: T[][] = [];
  for (const x of sorted) {
    const last = out.at(-1);
    if (last && daysBetween(date(last.at(-1)!), date(x)) <= window) last.push(x);
    else out.push([x]);
  }
  return out.filter((c) => c.length > 1);
}

function groupBy<T>(items: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of items) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
}

function make(type: FindingType, severity: Severity, affectedIds: string[], amount: number, evidenceIds: string[], data: Finding['data']): Finding {
  const ids = [...affectedIds].sort();
  return { key: findingKey(type, ids), type, severity, affectedIds: ids, amount: Math.round(amount), evidenceIds, data };
}

/**
 * Reads the books of one month and returns what an accountant would ask about, most urgent first.
 * Deterministic and side-effect free: the same books always give the same findings.
 */
export function detect(books: Books, rules = RULES): Finding[] {
  const { from, to } = monthBounds(books.period);
  const inPeriod = (d: string) => d >= from && d <= to;
  const out: Finding[] = [];

  // ---------- expenses entered twice ----------
  const periodExpenses = books.expenses.filter((e) => inPeriod(e.date));
  const duplicated = new Set<string>();
  const duplicateExtra = new Map<string, number>(); // category → extra money from double entries
  for (const group of groupBy(periodExpenses, (e) => `${e.category}\u0000${e.amount}`).values()) {
    for (const c of clusters(group, (e) => e.date, rules.duplicateWindowDays)) {
      const extra = c[0].amount * (c.length - 1);
      c.forEach((e) => duplicated.add(e.id));
      duplicateExtra.set(c[0].category, (duplicateExtra.get(c[0].category) ?? 0) + extra);
      out.push(
        make(
          'duplicate_expense',
          extra >= rules.highAmount ? 'high' : 'medium',
          c.map((e) => e.id),
          extra,
          c.map((e) => e.id),
          {
            category: c[0].category,
            count: c.length,
            each: c[0].amount,
            from: c[0].date,
            to: c.at(-1)!.date,
          },
        ),
      );
    }
  }

  // ---------- family paid twice / paid more than billed ----------
  const paymentsByInvoice = groupBy(books.payments, (p) => p.invoiceId);
  for (const inv of books.invoices) {
    const pays = paymentsByInvoice.get(inv.id) ?? [];
    if (!pays.length || !(inv.period === books.period || pays.some((p) => inPeriod(p.paidAt)))) continue;
    const billed = inv.status === 'cancelled' ? 0 : inv.amount;
    let over = pays.reduce((s, p) => s + p.amount, 0) - billed;
    if (over < rules.overpaidMin) continue;
    for (const group of groupBy(pays, (p) => String(p.amount)).values()) {
      for (const c of clusters<BookPayment>(group, (p) => p.paidAt, rules.duplicateWindowDays)) {
        const amount = Math.min(c[0].amount * (c.length - 1), over);
        if (amount < rules.overpaidMin) continue;
        over -= amount;
        out.push(
          make(
            'duplicate_payment',
            'high',
            c.map((p) => p.id),
            amount,
            [inv.id, ...c.map((p) => p.id)],
            {
              count: c.length,
              each: c[0].amount,
              invoicePeriod: inv.period,
              invoiceId: inv.id,
            },
          ),
        );
      }
    }
    if (over >= rules.overpaidMin) {
      out.push(
        make('overpayment', 'medium', [inv.id], over, [inv.id, ...pays.map((p) => p.id)], {
          billed,
          paid: pays.reduce((s, p) => s + p.amount, 0),
          invoicePeriod: inv.period,
          cancelled: inv.status === 'cancelled' ? 1 : 0,
        }),
      );
    }
  }

  // ---------- active contract without a bill (only once the month was billed at all) ----------
  const billedThisMonth = new Set(books.invoices.filter((i) => i.period === books.period).map((i) => i.contractId));
  if (billedThisMonth.size) {
    for (const c of books.contracts) {
      if (c.startDate > to || (c.endDate && c.endDate < from) || billedThisMonth.has(c.id)) continue;
      out.push(make('unbilled_contract', 'high', [c.id], c.monthlyPrice, [c.id], { startDate: c.startDate, price: c.monthlyPrice }));
    }
  }

  // ---------- a category suddenly costs much more than usual ----------
  const months = books.history.filter((m) => books.expenses.some((e) => e.date >= m && e.date <= monthBounds(m).to));
  if (months.length >= rules.minHistoryMonths) {
    for (const [category, list] of groupBy(periodExpenses, (e) => e.category)) {
      const current = list.reduce((s, e) => s + e.amount, 0) - (duplicateExtra.get(category) ?? 0);
      const average = months.reduce((s, m) => s + sumIn(books.expenses, category, m, monthBounds(m).to), 0) / months.length;
      const spike = average > 0 ? current > rules.spikeRatio * average && current - average >= rules.spikeMinDelta : current >= rules.spikeNewCategoryMin;
      if (!spike) continue;
      out.push(
        make(
          'expense_spike',
          'medium',
          [category],
          current - average,
          list.map((e) => e.id),
          {
            category,
            current,
            average: Math.round(average / 100) * 100,
            ratio: average > 0 ? Math.round((current / average) * 10) / 10 : 0,
            months: months.length,
          },
        ),
      );
    }
  }

  // ---------- large manual credits to families ----------
  const price = new Map(books.contracts.map((c) => [c.id, c.monthlyPrice]));
  for (const r of books.recalcs) {
    if (r.reason !== 'manual' || r.auto || r.amount >= 0 || !inPeriod(r.date)) continue;
    const credit = -r.amount;
    const p = price.get(r.contractId) ?? 0;
    if (credit < rules.creditMin && !(p > 0 && credit >= p * rules.creditShareOfPrice)) continue;
    out.push(
      make('large_manual_credit', p > 0 && credit >= p ? 'high' : 'medium', [r.id], credit, [r.id, r.contractId], {
        credit,
        price: p,
        contractId: r.contractId,
      }),
    );
  }

  // ---------- salary much higher than usual ----------
  for (const [mentorId, list] of groupBy(books.payrolls, (p) => p.mentorId)) {
    const cur = list.find((p) => p.period === books.period);
    const past = list.filter((p) => books.history.includes(p.period));
    if (!cur || past.length < rules.minHistoryMonths) continue;
    const average = past.reduce((s, p) => s + p.total, 0) / past.length;
    if (cur.total > rules.payrollRatio * average && cur.total - average >= rules.payrollMinDelta) {
      out.push(
        make(
          'payroll_jump',
          'medium',
          [cur.id],
          cur.total - average,
          past.map((p) => p.id),
          { current: cur.total, average: Math.round(average / 100) * 100, mentorId },
        ),
      );
    }
  }

  // ---------- big expense nobody explained ----------
  const history = books.expenses.filter((e) => !inPeriod(e.date));
  for (const e of periodExpenses) {
    if (e.amount < rules.undocumentedMin || !blank(e.comment) || duplicated.has(e.id)) continue;
    if (history.some((h) => h.category === e.category && h.amount === e.amount)) continue; // rent and other fixed monthly bills
    out.push(make('undocumented_expense', 'low', [e.id], e.amount, [e.id], { category: e.category, date: e.date }));
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.amount - a.amount || a.key.localeCompare(b.key));
}

function sumIn(expenses: BookExpense[], category: string, from: string, to: string) {
  return expenses.filter((e) => e.category === category && e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0);
}

/** One Russian sentence per finding — for the assistant and the AI summary (the page builds its own text per language). */
export function describe(f: Finding): string {
  const d = f.data;
  switch (f.type) {
    case 'duplicate_expense':
      return `Расход «${d.category}» по ${tenge(Number(d.each))} записан ${d.count} раза (${d.from}–${d.to}) — похоже на двойную запись, лишние ${tenge(f.amount)}.`;
    case 'duplicate_payment':
      return `Оплата ${tenge(Number(d.each))} по одному счёту внесена ${d.count} раза за несколько дней — семья переплатила ${tenge(f.amount)}.`;
    case 'overpayment':
      return Number(d.cancelled)
        ? `По отменённому счёту принято ${tenge(Number(d.paid))} — деньги надо вернуть или перенести.`
        : `По счёту на ${tenge(Number(d.billed))} оплачено ${tenge(Number(d.paid))} — переплата ${tenge(f.amount)}.`;
    case 'unbilled_contract':
      return `Действующий договор без счёта за месяц — не выставлено ${tenge(f.amount)}.`;
    case 'expense_spike':
      return Number(d.average)
        ? `Расходы «${d.category}»: ${tenge(Number(d.current))} против обычных ${tenge(Number(d.average))} (×${d.ratio}).`
        : `Новая статья расходов «${d.category}»: сразу ${tenge(Number(d.current))}.`;
    case 'large_manual_credit':
      return `Ручной перерасчёт семье на −${tenge(f.amount)}${Number(d.price) ? ` при цене ${tenge(Number(d.price))} в месяц` : ''}.`;
    case 'payroll_jump':
      return `Зарплата ментора ${tenge(Number(d.current))} против обычных ${tenge(Number(d.average))}.`;
    case 'undocumented_expense':
      return `Крупный расход «${d.category}» ${tenge(f.amount)} от ${d.date} без комментария.`;
  }
}
