import { forecast, ForecastRow } from './forecast';

const base: ForecastRow = {
  course: 'А', level: null, groupName: null, subscription: null,
  dueDay: 10, registered: null, billed: null, paid: 0, overdue: 0,
};
const run = (...rows: Partial<ForecastRow>[]) =>
  forecast(rows.map(row => ({ ...base, ...row })), '2026-02-28', '2026-02-28');

it('counts actual receipts, keeping extra money separate from other students', () => {
  expect(run({ paid: 2100000 }, { course: 'Б', paid: 100 }, { course: 'LEGO B', dueDay: null }))
    .toMatchObject({ a: 1, b: 2, expected: 5900000, paid: 2100100, remaining: 4199900, excess: 400000,
      full: 1, partial: 1, unpaid: 1, overdue: 2099900, late: 1, noDeadline: 1 });
});

it('uses invoices once and only counts overdue invoice balances', () => {
  expect(run({ billed: 3000000, registered: 1700000, paid: 1000000, overdue: 500000 }))
    .toMatchObject({ expected: 3000000, paid: 1000000, overdue: 500000, remaining: 2000000, a: 0 });
});

it('clamps a deadline to month end and excludes a missing rate', () => {
  expect(run({ course: null, subscription: 2100000, dueDay: 31 }, { course: 'Python' }))
    .toMatchObject({ expected: 2100000, late: 0, unknown: 1, unpaid: 1 });
});

it('uses group codes before shared course metadata, including Latin and Cyrillic C', () => {
  expect(run({ groupName: 'A1' }, { groupName: 'B2' }, { groupName: 'C1' }, { groupName: 'С2', level: 'А', paid: 1250000 }))
    .toMatchObject({ a: 1, b: 1, c: 2, other: 0, expected: 8800000, paid: 1250000, remaining: 7550000 });
});

it('keeps an invoiced C student out of tariff estimates', () => {
  expect(run({ groupName: 'C2', billed: 1250000, paid: 1250000 }))
    .toMatchObject({ c: 0, other: 1, expected: 1250000, full: 1, remaining: 0 });
});

it('calculates maximum gross tuition independent of receipts and discounts', () => {
  expect(run({ groupName: 'A1', paid: 1 }, { groupName: 'B2', paid: 0 },
    { groupName: 'C1', billed: 1250000 }, { course: null, subscription: 2100000 },
    { course: null, registered: 100, paid: 100 }).maximum).toBe(8400000);
});
