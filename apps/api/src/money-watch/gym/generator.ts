import { addDays, monthBounds } from '../../common/time';
import type { BookContract, BookExpense, BookInvoice, BookPayment, BookPayroll, BookRecalc, Books, FindingType } from '../money-watch.types';

/**
 * Training gym, part 1: synthetic books of a robotics centre with known errors.
 *
 * Same idea as the auditgym of Space-Team-Genesis: a seeded generator builds consistent books (contracts, invoices,
 * payments, recalculations, expenses, payroll for 4 months), injects errors and records the truth. The traps are the
 * real ones — monthly rent with the same sum, payments split in two equal halves, small goodwill credits, bills and
 * salaries that wobble ±15 % — so a policy that flags everything loses, and staying silent on clean books wins.
 */

export interface Truth {
  type: FindingType;
  affectedIds: string[];
  amount: number;
}

export interface Episode {
  seed: number;
  books: Books;
  truth: Truth[];
}

export const ISSUE_TYPES: FindingType[] = [
  'duplicate_expense',
  'duplicate_payment',
  'overpayment',
  'unbilled_contract',
  'expense_spike',
  'large_manual_credit',
  'payroll_jump',
  'undocumented_expense',
];

/** mulberry32 — tiny, fast, good enough for test data, identical on every machine */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  return {
    next,
    int,
    /** money in tiyn, rounded to whole tenge × step */
    money: (lo: number, hi: number, step = 1000) => Math.round((lo + next() * (hi - lo)) / step) * step,
    pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)],
    shuffle: <T>(xs: readonly T[]) => {
      const out = [...xs];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

const PERIOD = '2026-11-01';
const HISTORY = ['2026-10-01', '2026-09-01', '2026-08-01'];
const day = (month: string, d: number) => `${month.slice(0, 8)}${String(Math.min(d, Number(monthBounds(month).to.slice(8)))).padStart(2, '0')}`;

export interface EpisodeOptions {
  /** how many errors to inject (0 = clean books); default: 0–4, a fifth of the episodes clean */
  issues?: number;
  /** restrict the error types (e.g. to train one detector) */
  types?: FindingType[];
}

export function makeEpisode(seed: number, opts: EpisodeOptions = {}): Episode {
  const r = rng(seed * 7919 + 17);
  let n = 0;
  const id = (p: string) => `${p}-${++n}`;
  const months = [PERIOD, ...HISTORY];

  // ---------- contracts, invoices, payments of the month ----------
  const contracts: BookContract[] = [];
  const invoices: BookInvoice[] = [];
  const payments: BookPayment[] = [];
  const recalcs: BookRecalc[] = [];
  const single: string[] = []; // invoices paid with exactly one payment — targets for payment errors
  const count = r.int(15, 35);
  for (let i = 0; i < count; i++) {
    const price = r.pick([1_700_000, 1_800_000, 2_100_000]);
    const kind = r.next();
    if (kind < 0.06) {
      // finished before the month: no bill expected (distractor for unbilled)
      contracts.push({
        id: id('contract'),
        startDate: day(r.pick(HISTORY.slice(1)), r.int(1, 10)),
        endDate: day(HISTORY[0], r.int(1, 28)),
        monthlyPrice: price,
      });
      continue;
    }
    if (kind < 0.1) {
      // starts next month: no bill expected either
      contracts.push({ id: id('contract'), startDate: '2026-12-01', endDate: null, monthlyPrice: price });
      continue;
    }
    const c: BookContract = {
      id: id('contract'),
      startDate: kind < 0.2 ? day(PERIOD, r.int(2, 12)) : day(r.pick(HISTORY), r.int(1, 15)),
      endDate: null,
      monthlyPrice: price,
    };
    contracts.push(c);
    const inv: BookInvoice = { id: id('invoice'), contractId: c.id, period: PERIOD, amount: price, status: 'unpaid' };
    if (r.next() < 0.25) {
      // an excused absence, recalculated automatically — never a finding
      const credit = Math.round(price / 8 / 100) * 100;
      recalcs.push({ id: id('recalc'), contractId: c.id, reason: 'excused_absence', amount: -credit, date: day(PERIOD, r.int(3, 25)), auto: true });
      inv.amount -= credit;
    }
    if (r.next() < 0.12) {
      // a small goodwill credit by hand — below the threshold on purpose
      const credit = r.money(200_000, 500_000, 10_000);
      recalcs.push({ id: id('recalc'), contractId: c.id, reason: 'manual', amount: -credit, date: day(PERIOD, r.int(3, 25)), auto: false });
      inv.amount -= credit;
    }
    invoices.push(inv);
    const how = r.next();
    if (how < 0.6) {
      payments.push({ id: id('payment'), invoiceId: inv.id, amount: inv.amount, paidAt: day(PERIOD, r.int(1, 15)) });
      inv.status = 'paid';
      single.push(inv.id);
    } else if (how < 0.78) {
      // split payment, often two equal halves a day apart: same sum, same invoice — but not paid twice
      const first = r.next() < 0.5 ? Math.round(inv.amount / 2) : r.money(500_000, inv.amount - 300_000, 10_000);
      const d = r.int(1, 14);
      payments.push({ id: id('payment'), invoiceId: inv.id, amount: first, paidAt: day(PERIOD, d) });
      payments.push({ id: id('payment'), invoiceId: inv.id, amount: inv.amount - first, paidAt: day(PERIOD, d + r.int(0, 10)) });
      inv.status = 'paid';
    } else if (how < 0.88) {
      payments.push({ id: id('payment'), invoiceId: inv.id, amount: r.money(300_000, inv.amount - 200_000, 10_000), paidAt: day(PERIOD, r.int(1, 20)) });
      inv.status = 'partial';
    } else {
      inv.status = r.next() < 0.5 ? 'overdue' : 'unpaid';
    }
  }

  // ---------- expenses: four months of a normal centre ----------
  const expenses: BookExpense[] = [];
  const rent = r.money(20_000_000, 35_000_000, 100_000);
  const usedAmounts = new Set<string>();
  const unique = (category: string, lo: number, hi: number) => {
    for (;;) {
      const a = r.money(lo, hi);
      if (!usedAmounts.has(`${category}:${a}`)) {
        usedAmounts.add(`${category}:${a}`);
        return a;
      }
    }
  };
  for (const m of months) {
    // rent: the same sum every month and nobody writes a comment — must not be called undocumented or a duplicate
    expenses.push({ id: id('expense'), category: 'Аренда', amount: rent, date: day(m, r.int(1, 5)), comment: null });
    expenses.push({
      id: id('expense'),
      category: 'Коммунальные',
      amount: r.money(2_600_000, 3_400_000),
      date: day(m, r.int(8, 15)),
      comment: 'Свет, вода, интернет',
    });
    expenses.push({ id: id('expense'), category: 'Налоги', amount: r.money(1_800_000, 2_200_000), date: day(m, r.int(20, 25)), comment: 'Упрощёнка' });
    expenses.push({ id: id('expense'), category: 'Реклама', amount: r.money(2_000_000, 3_000_000), date: day(m, r.int(5, 20)), comment: 'Таргет в Instagram' });
    expenses.push({
      id: id('expense'),
      category: 'Оборудование и наборы',
      amount: unique('eq', 8_000_000, 12_000_000),
      date: day(m, r.int(3, 25)),
      comment: 'Наборы и запчасти',
    });
    const d0 = r.int(1, 6);
    for (const [k, d] of [d0, d0 + r.int(6, 9), d0 + r.int(16, 21)].entries()) {
      expenses.push({
        id: id('expense'),
        category: 'Расходники',
        amount: unique('cons', 600_000, 1_000_000),
        date: day(m, d),
        comment: `Батарейки, бумага (${k + 1})`,
      });
    }
  }
  if (r.next() < 0.5) {
    // the same purchase twice in a month, but two weeks apart: not a duplicate
    const twin = expenses.find((e) => e.category === 'Расходники' && e.date.startsWith(PERIOD.slice(0, 7)))!;
    expenses.push({
      id: id('expense'),
      category: 'Расходники',
      amount: twin.amount,
      date: addDays(twin.date, 14) > monthBounds(PERIOD).to ? addDays(twin.date, -14) : addDays(twin.date, 14),
      comment: 'Тот же набор батареек',
    });
  }

  // ---------- payroll ----------
  const payrolls: BookPayroll[] = [];
  const mentors = r.int(3, 5);
  for (let i = 0; i < mentors; i++) {
    const base = r.money(15_000_000, 30_000_000, 100_000);
    for (const m of months)
      payrolls.push({ id: id('payroll'), mentorId: `mentor-${i + 1}`, period: m, total: Math.round((base * (0.9 + r.next() * 0.2)) / 100) * 100 });
  }

  // ---------- inject errors ----------
  const books: Books = { period: PERIOD, history: HISTORY, expenses, invoices, payments, contracts, recalcs, payrolls };
  const pool = opts.types ?? ISSUE_TYPES;
  const k = opts.issues ?? (r.next() < 0.2 ? 0 : r.int(1, 4));
  const chosen = r.shuffle(pool).slice(0, Math.min(k, pool.length));
  // unbilled first: it removes an invoice the payment errors must not touch
  chosen.sort((a, b) => (a === 'unbilled_contract' ? -1 : b === 'unbilled_contract' ? 1 : 0) || (a === 'expense_spike' ? 1 : b === 'expense_spike' ? -1 : 0));
  const truth: Truth[] = [];
  const takenInvoices = new Set<string>();
  const inPeriod = (d: string) => d.startsWith(PERIOD.slice(0, 7));
  const clampDay = (d: string, plus: number) => (addDays(d, plus) <= monthBounds(PERIOD).to ? addDays(d, plus) : addDays(d, -plus));
  const singlePaid = () => r.shuffle(single.filter((i) => !takenInvoices.has(i) && invoices.some((x) => x.id === i)))[0];

  for (const type of chosen) {
    switch (type) {
      case 'unbilled_contract': {
        const inv = r.pick(invoices);
        books.invoices = books.invoices.filter((i) => i !== inv);
        books.payments = books.payments.filter((p) => p.invoiceId !== inv.id);
        takenInvoices.add(inv.id);
        const c = contracts.find((x) => x.id === inv.contractId)!;
        truth.push({ type, affectedIds: [c.id], amount: c.monthlyPrice });
        break;
      }
      case 'duplicate_payment': {
        const invId = singlePaid();
        if (!invId) break;
        takenInvoices.add(invId);
        const p = books.payments.find((x) => x.invoiceId === invId)!;
        const copy = { ...p, id: id('payment'), paidAt: clampDay(p.paidAt, r.int(0, 2)) };
        books.payments.push(copy);
        truth.push({ type, affectedIds: [p.id, copy.id].sort(), amount: p.amount });
        break;
      }
      case 'overpayment': {
        const invId = singlePaid();
        if (!invId) break;
        takenInvoices.add(invId);
        const p = books.payments.find((x) => x.invoiceId === invId)!;
        const extra = r.money(100_000, 1_000_000, 10_000);
        p.amount += extra;
        truth.push({ type, affectedIds: [invId], amount: extra });
        break;
      }
      case 'duplicate_expense': {
        const e = r.pick(expenses.filter((x) => inPeriod(x.date) && (x.category === 'Расходники' || x.category === 'Реклама')));
        const copy = { ...e, id: id('expense'), date: clampDay(e.date, r.int(0, 2)) };
        books.expenses.push(copy);
        truth.push({ type, affectedIds: [e.id, copy.id].sort(), amount: e.amount });
        break;
      }
      case 'large_manual_credit': {
        const inv = r.pick(books.invoices);
        const c = contracts.find((x) => x.id === inv.contractId)!;
        const credit = Math.round((c.monthlyPrice * (0.6 + r.next() * 0.4)) / 10_000) * 10_000;
        const rc: BookRecalc = { id: id('recalc'), contractId: c.id, reason: 'manual', amount: -credit, date: day(PERIOD, r.int(3, 25)), auto: false };
        books.recalcs.push(rc);
        truth.push({ type, affectedIds: [rc.id], amount: credit });
        break;
      }
      case 'payroll_jump': {
        const mentor = `mentor-${r.int(1, mentors)}`;
        const cur = payrolls.find((p) => p.mentorId === mentor && p.period === PERIOD)!;
        const past = payrolls.filter((p) => p.mentorId === mentor && p.period !== PERIOD);
        const avg = past.reduce((s, p) => s + p.total, 0) / past.length;
        cur.total = Math.round((avg * (1.8 + r.next() * 0.7)) / 100) * 100;
        truth.push({ type, affectedIds: [cur.id], amount: Math.round(cur.total - avg) });
        break;
      }
      case 'undocumented_expense': {
        // the regular equipment purchase of the month loses its comment and gets an unusual sum — the category total stays normal
        const e = expenses.find((x) => inPeriod(x.date) && x.category === 'Оборудование и наборы')!;
        e.comment = null;
        e.amount = unique('eq', 8_000_000, 12_000_000) + 500;
        truth.push({ type, affectedIds: [e.id], amount: e.amount });
        break;
      }
      case 'expense_spike': {
        // last on purpose: the expected sum depends on everything else in the category (double entries excluded)
        const avg = HISTORY.reduce((s, m) => s + sum(books.expenses, 'Реклама', m), 0) / HISTORY.length;
        const now = sum(books.expenses, 'Реклама', PERIOD);
        const target = Math.round((avg * (2.5 + r.next() * 1.5)) / 1000) * 1000;
        const dupExtra = truth
          .filter((t) => t.type === 'duplicate_expense' && books.expenses.find((e) => e.id === t.affectedIds[0])?.category === 'Реклама')
          .reduce((s, t) => s + t.amount, 0);
        const add = target - (now - dupExtra);
        books.expenses.push({
          id: id('expense'),
          category: 'Реклама',
          amount: add,
          date: day(PERIOD, r.int(10, 28)),
          comment: 'Большая кампания к Новому году',
        });
        truth.push({ type, affectedIds: ['Реклама'], amount: Math.round(target - avg) });
        break;
      }
    }
  }
  return { seed, books, truth };
}

function sum(expenses: BookExpense[], category: string, month: string) {
  const { from, to } = monthBounds(month);
  return expenses.filter((e) => e.category === category && e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0);
}
