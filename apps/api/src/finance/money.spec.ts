import { DiscountKind, PaySchemeType, TariffType } from './finance.entities';
import { computeInvoice, computePayroll, discountAmount, dueDateFor, fmtMoney, invoiceStatus, lessonPrice, monthBounds, shiftMonth } from './money';

const monthly = { name: 'LEGO, 8 занятий', type: TariffType.MONTHLY, price: 2_500_000, lessonsPerPeriod: 8 };

describe('money calculations', () => {
  it('formats tenge', () => {
    expect(fmtMoney(2_500_000)).toBe('25 000 ₸');
    expect(fmtMoney(312_550)).toBe('3 125,50 ₸');
  });

  it('lesson price = subscription / lessons in the month, falls back to the tariff', () => {
    expect(lessonPrice(monthly, 8)).toBe(312_500);
    expect(lessonPrice(monthly, 10)).toBe(250_000);
    expect(lessonPrice(monthly, 0)).toBe(312_500);
    expect(lessonPrice({ ...monthly, type: TariffType.PER_LESSON, price: 400_000 }, 9)).toBe(400_000);
  });

  it('full month with a 10 % sibling discount and two credits', () => {
    const r = computeInvoice({
      tariff: monthly,
      discount: { name: 'Брат/сестра', kind: DiscountKind.PERCENT, value: 10 },
      lessonsInPeriod: 8,
      lessonsFromStart: 8,
      joinedMidPeriod: false,
      prorate: true,
      recalcs: [
        { label: 'Болезнь 12.11', formula: '25 000 ₸ / 8', amount: -312_500 },
        { label: 'Отмена центром 19.11', formula: '25 000 ₸ / 8', amount: -312_500 },
      ],
    });
    expect(r.breakdown.base).toBe(2_500_000);
    expect(r.breakdown.discount?.amount).toBe(250_000);
    expect(r.breakdown.recalcTotal).toBe(-625_000);
    expect(r.amount).toBe(1_625_000);
    expect(r.breakdown.lines.reduce((s, l) => s + l.amount, 0)).toBe(r.amount);
  });

  it('mid-month join is prorated by remaining lessons', () => {
    const r = computeInvoice({ tariff: monthly, discount: null, lessonsInPeriod: 8, lessonsFromStart: 3, joinedMidPeriod: true, prorate: true, recalcs: [] });
    expect(r.amount).toBe(937_500);
    expect(r.breakdown.lines[0].formula).toContain('× 3');
    const noProrate = computeInvoice({
      tariff: monthly,
      discount: null,
      lessonsInPeriod: 8,
      lessonsFromStart: 3,
      joinedMidPeriod: true,
      prorate: false,
      recalcs: [],
    });
    expect(noProrate.amount).toBe(2_500_000);
  });

  it('per-lesson tariff and amount discount never go below zero', () => {
    const per = { ...monthly, type: TariffType.PER_LESSON, price: 400_000 };
    expect(
      computeInvoice({ tariff: per, discount: null, lessonsInPeriod: 9, lessonsFromStart: 9, joinedMidPeriod: false, prorate: true, recalcs: [] }).amount,
    ).toBe(3_600_000);
    expect(discountAmount({ name: 'x', kind: DiscountKind.AMOUNT, value: 9_999_999 }, 100)).toBe(100);
    const r = computeInvoice({
      tariff: monthly,
      discount: null,
      lessonsInPeriod: 8,
      lessonsFromStart: 8,
      joinedMidPeriod: false,
      prorate: true,
      recalcs: [{ label: 'x', formula: '', amount: -9_000_000 }],
    });
    expect(r.amount).toBe(0);
  });

  it('invoice status', () => {
    expect(invoiceStatus(100, 0, '2026-12-10', '2026-12-05')).toBe('unpaid');
    expect(invoiceStatus(100, 40, '2026-12-10', '2026-12-05')).toBe('partial');
    expect(invoiceStatus(100, 40, '2026-12-10', '2026-12-11')).toBe('overdue');
    expect(invoiceStatus(100, 100, '2026-12-10', '2026-12-11')).toBe('paid');
  });

  it('payroll schemes', () => {
    expect(computePayroll({ type: PaySchemeType.PER_LESSON, rate: 500_000, lessons: 20, students: 0, revenue: 0 }).base).toBe(10_000_000);
    expect(computePayroll({ type: PaySchemeType.PER_STUDENT, rate: 80_000, lessons: 0, students: 120, revenue: 0 }).base).toBe(9_600_000);
    expect(computePayroll({ type: PaySchemeType.SALARY, rate: 25_000_000, lessons: 0, students: 0, revenue: 0 }).base).toBe(25_000_000);
    expect(computePayroll({ type: PaySchemeType.PERCENT, rate: 2500, lessons: 0, students: 0, revenue: 40_000_000 }).base).toBe(10_000_000);
  });

  it('month helpers', () => {
    expect(monthBounds('2026-02-01')).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
    expect(shiftMonth('2026-01-01', -1)).toBe('2025-12-01');
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01');
    expect(dueDateFor('2026-02-01', 31)).toBe('2026-02-28');
  });
});
