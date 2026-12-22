export interface ForecastRow {
  course: string | null;
  level: string | null;
  groupName: string | null;
  subscription: number | null;
  dueDay: number | null;
  registered: number | null;
  billed: number | null;
  paid: number;
  overdue: number;
}

// All monetary values are in tiyn. Never offset one student's balance with another's surplus.
export function forecast(rows: ForecastRow[], lastDay: string, today: string) {
  const result = {
    maximum: 0, expected: 0, paid: 0, remaining: 0, overdue: 0, excess: 0,
    full: 0, partial: 0, unpaid: 0, late: 0, unknown: 0, noDeadline: 0,
    a: 0, b: 0, c: 0, other: 0, students: rows.length,
  };
  for (const row of rows) {
    // Groups like C1 and C2 can share a course named А with A1 and A2.
    const tier = [row.groupName, row.level, row.course]
      .map(v => v?.trim().toUpperCase().match(/(?:^|[\s-])([AАBБВCС])(?=$|[\s\d-])/u)?.[1])
      .find(Boolean);
    const key = tier === 'A' || tier === 'А' ? 'a' : tier === 'C' || tier === 'С' ? 'c' : 'b';
    const rate = { a: 1700000, b: 2100000, c: 2500000 }[key];
    // Payment amounts and discounted invoices do not change full-price potential.
    result.maximum += tier ? rate : (row.subscription || row.billed || 0);
    let expected = row.billed;
    if (expected === null && tier) {
      expected = rate;
      result[key]++;
    } else {
      expected ??= row.subscription || row.registered;
      if (expected) result.other++;
    }
    result.paid += row.paid;
    if (expected === null || (!expected && row.billed === null)) {
      result.unknown++;
      continue;
    }
    result.expected += expected;
    const balance = Math.max(0, expected - row.paid);
    result.remaining += balance;
    result.excess += Math.max(0, row.paid - expected);
    if (!balance) {
      result.full++;
      continue;
    }
    if (row.paid) result.partial++;
    else result.unpaid++;
    let overdue = row.overdue;
    if (row.billed === null) {
      if (!row.dueDay || row.dueDay < 1 || row.dueDay > 31) {
        result.noDeadline++;
        continue;
      }
      const day = Math.min(row.dueDay, Number(lastDay.slice(-2)));
      const due = lastDay.slice(0, 8) + String(day).padStart(2, '0');
      overdue = due < today ? balance : 0;
    }
    if (overdue > 0) {
      result.late++;
      result.overdue += Math.min(overdue, balance);
    }
  }
  return result;
}
