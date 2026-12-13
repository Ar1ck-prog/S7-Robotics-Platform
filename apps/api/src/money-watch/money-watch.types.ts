/**
 * «Куда уходят деньги» — the books the money watch reads and the findings it reports.
 *
 * Everything here is plain data: the detectors are pure functions over `Books`, so the same code runs on the
 * live database (MoneyWatchService loads the books) and in the training gym (the generator builds synthetic books
 * with known errors). All sums are in tiyn (1 ₸ = 100), dates are local `YYYY-MM-DD`, periods are the 1st of a month.
 */

export interface BookExpense {
  id: string;
  category: string;
  amount: number;
  date: string;
  comment: string | null;
}

export interface BookInvoice {
  id: string;
  contractId: string;
  period: string;
  amount: number;
  status: 'unpaid' | 'partial' | 'paid' | 'overdue' | 'cancelled';
}

export interface BookPayment {
  id: string;
  invoiceId: string;
  amount: number;
  paidAt: string;
}

export interface BookContract {
  id: string;
  startDate: string;
  endDate: string | null;
  /** monthly price the family is expected to pay (tariff price × lessons for per-lesson tariffs), 0 = unknown */
  monthlyPrice: number;
}

export interface BookRecalc {
  id: string;
  contractId: string;
  reason: 'excused_absence' | 'center_cancel' | 'unexcused_absence' | 'mid_month' | 'transfer' | 'manual';
  /** negative = credit to the family */
  amount: number;
  /** local date the correction was made */
  date: string;
  auto: boolean;
}

export interface BookPayroll {
  id: string;
  mentorId: string;
  period: string;
  total: number;
}

export interface Books {
  /** the month under review, YYYY-MM-01 */
  period: string;
  /** earlier months used as the baseline, newest first, YYYY-MM-01 */
  history: string[];
  /** expenses of the period and of the history months */
  expenses: BookExpense[];
  /** invoices of the period plus older invoices that received money in the period */
  invoices: BookInvoice[];
  /** every payment of those invoices */
  payments: BookPayment[];
  /** contracts that were active during the period */
  contracts: BookContract[];
  /** recalculations made in the period */
  recalcs: BookRecalc[];
  /** payroll of the period and of the history months */
  payrolls: BookPayroll[];
}

export const FINDING_TYPES = [
  'duplicate_expense',
  'duplicate_payment',
  'overpayment',
  'unbilled_contract',
  'expense_spike',
  'large_manual_credit',
  'payroll_jump',
  'undocumented_expense',
] as const;
export type FindingType = (typeof FINDING_TYPES)[number];

export type Severity = 'high' | 'medium' | 'low';

/**
 * One thing worth a look. `affectedIds` is canonical (sorted) and together with `type` forms the stable `key`,
 * so a finding dismissed by the admin stays dismissed when the page is reloaded.
 */
export interface Finding {
  key: string;
  type: FindingType;
  severity: Severity;
  /** records that are wrong (expense / payment / invoice / contract / recalc / payroll ids, or a category name for a spike) */
  affectedIds: string[];
  /** the money at stake, tiyn: the extra charge, the overpaid sum, the unbilled price, the jump over the usual level */
  amount: number;
  /** records that prove it (the duplicates, the history the spike is compared with, …) */
  evidenceIds: string[];
  /** numbers for the text on the page; the page builds the sentence in the admin's language */
  data: Record<string, string | number>;
}

export const findingKey = (type: FindingType, ids: string[]) => `${type}:${[...ids].sort().join(',')}`;
