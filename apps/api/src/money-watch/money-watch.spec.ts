import { describe as describeFinding, detect } from './detectors';
import { detectorPolicy, flagAllPolicy, oraclePolicy, silentPolicy, type PolicyResult } from './gym/env';
import { score } from './gym/evaluator';
import { makeEpisode } from './gym/generator';
import { runGym } from './gym/report';
import type { Books } from './money-watch.types';

const empty = (over: Partial<Books> = {}): Books => ({
  period: '2026-11-01',
  history: ['2026-10-01', '2026-09-01', '2026-08-01'],
  expenses: [],
  invoices: [],
  payments: [],
  contracts: [],
  recalcs: [],
  payrolls: [],
  ...over,
});

const regular = (month: string, n: number) => [
  { id: `rent-${n}`, category: 'Аренда', amount: 25_000_000, date: `${month}-02`, comment: null },
  { id: `ad-${n}`, category: 'Реклама', amount: 2_500_000 + n * 1000, date: `${month}-10`, comment: 'Instagram' },
];

describe('money watch detectors', () => {
  it('stays silent on a normal month: monthly rent, equal split payments, small goodwill credit', () => {
    const books = empty({
      expenses: [...regular('2026-11', 0), ...regular('2026-10', 1), ...regular('2026-09', 2), ...regular('2026-08', 3)],
      contracts: [{ id: 'c1', startDate: '2026-09-01', endDate: null, monthlyPrice: 1_700_000 }],
      invoices: [{ id: 'i1', contractId: 'c1', period: '2026-11-01', amount: 1_700_000, status: 'paid' }],
      payments: [
        { id: 'p1', invoiceId: 'i1', amount: 850_000, paidAt: '2026-11-03' },
        { id: 'p2', invoiceId: 'i1', amount: 850_000, paidAt: '2026-11-04' },
      ],
      recalcs: [{ id: 'r1', contractId: 'c1', reason: 'manual', amount: -300_000, date: '2026-11-05', auto: false }],
    });
    expect(detect(books)).toEqual([]);
  });

  it('a double entry is reported once, and does not also count as a spike of its category', () => {
    const expenses = [...regular('2026-11', 0), ...regular('2026-10', 1), ...regular('2026-09', 2), ...regular('2026-08', 3)];
    expenses.push({ ...expenses[1], id: 'ad-dup', date: '2026-11-11' });
    const found = detect(empty({ expenses }));
    expect(found.map((f) => f.type)).toEqual(['duplicate_expense']);
    expect(found[0].affectedIds).toEqual(['ad-0', 'ad-dup']);
    expect(found[0].amount).toBe(2_500_000);
    expect(describeFinding(found[0])).toContain('двойную запись');
  });

  it('separates a payment entered twice from a simple overpayment', () => {
    const books = empty({
      contracts: [
        { id: 'c1', startDate: '2026-09-01', endDate: null, monthlyPrice: 1_700_000 },
        { id: 'c2', startDate: '2026-09-01', endDate: null, monthlyPrice: 2_100_000 },
      ],
      invoices: [
        { id: 'i1', contractId: 'c1', period: '2026-11-01', amount: 1_700_000, status: 'paid' },
        { id: 'i2', contractId: 'c2', period: '2026-11-01', amount: 2_100_000, status: 'paid' },
      ],
      payments: [
        { id: 'p1', invoiceId: 'i1', amount: 1_700_000, paidAt: '2026-11-03' },
        { id: 'p2', invoiceId: 'i1', amount: 1_700_000, paidAt: '2026-11-05' },
        { id: 'p3', invoiceId: 'i2', amount: 2_600_000, paidAt: '2026-11-03' },
      ],
    });
    const found = detect(books);
    expect(found.map((f) => [f.type, f.affectedIds, f.amount])).toEqual([
      ['duplicate_payment', ['p1', 'p2'], 1_700_000],
      ['overpayment', ['i2'], 500_000],
    ]);
  });

  it('asks about unbilled contracts only once the month was billed at all', () => {
    const contracts = [
      { id: 'c1', startDate: '2026-09-01', endDate: null, monthlyPrice: 1_700_000 },
      { id: 'c2', startDate: '2026-09-01', endDate: null, monthlyPrice: 2_100_000 },
      { id: 'old', startDate: '2026-08-01', endDate: '2026-10-20', monthlyPrice: 2_100_000 },
    ];
    expect(detect(empty({ contracts }))).toEqual([]);
    const found = detect(empty({ contracts, invoices: [{ id: 'i1', contractId: 'c1', period: '2026-11-01', amount: 1_700_000, status: 'unpaid' }] }));
    expect(found.map((f) => [f.type, f.affectedIds, f.amount])).toEqual([['unbilled_contract', ['c2'], 2_100_000]]);
  });

  it('the finding key is stable, so a dismissal survives a reload', () => {
    const e = makeEpisode(42, { issues: 4 });
    expect(detect(e.books).map((f) => f.key)).toEqual(detect(makeEpisode(42, { issues: 4 }).books).map((f) => f.key));
  });
});

describe('money watch gym', () => {
  it('episodes are reproducible from the seed', () => {
    expect(makeEpisode(7)).toEqual(makeEpisode(7));
    expect(makeEpisode(7)).not.toEqual(makeEpisode(8));
  });

  it('clean books: silence earns the full reward, false accusations cost it', () => {
    const e = makeEpisode(3, { issues: 0 });
    expect(e.truth).toEqual([]);
    expect(score([], []).f1).toBe(1);
    expect(score([], [], 0).reward).toBe(1);
    const flagged = flagAllPolicy(e) as PolicyResult;
    expect(score(e.truth, flagged.claims, flagged.steps).reward).toBe(-1);
    const quiet = detectorPolicy(e) as PolicyResult;
    expect(quiet.claims).toEqual([]);
  });

  it('a repeated finding is a false positive, a wrong sum is not a hit', () => {
    const truth = [{ type: 'overpayment' as const, affectedIds: ['i1'], amount: 500_000 }];
    const claim = { type: 'overpayment' as const, affectedIds: ['i1'], amount: 500_000, evidenceIds: ['i1'] };
    expect(score(truth, [claim, claim])).toMatchObject({ tp: 1, fp: 1, fn: 0 });
    expect(score(truth, [{ ...claim, amount: 400_000 }])).toMatchObject({ tp: 0, fp: 1, fn: 1 });
    expect(score(truth, [{ ...claim, amount: 504_000 }])).toMatchObject({ tp: 1 }); // within 1 %
    expect(score(truth, [{ ...claim, evidenceIds: [] }])).toMatchObject({ tp: 0 });
  });

  it('the detector beats every naive policy on held-out seeds and keeps precision on the traps', async () => {
    const r = await runGym({ detector: detectorPolicy, silent: silentPolicy, flag_all: flagAllPolicy, oracle: oraclePolicy }, 'dev', 150);
    const row = (p: string) => r.rows.find((x) => x.policy === p)!;
    expect(row('detector').precision).toBeGreaterThanOrEqual(0.95);
    expect(row('detector').recall).toBeGreaterThanOrEqual(0.95);
    expect(row('detector').reward).toBeGreaterThan(row('silent').reward);
    expect(row('silent').reward).toBeGreaterThan(row('flag_all').reward);
    expect(row('oracle').f1).toBe(1);
    expect(row('detector').cleanReward).toBeGreaterThan(0.9);
  });
});
