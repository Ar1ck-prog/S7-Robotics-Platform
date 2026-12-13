import { date, money } from './format';
import { tr } from './i18n';

/** «Куда уходят деньги» — mirrors apps/api/src/money-watch (sums in tiyn, periods YYYY-MM-01). */

export type FindingType =
  | 'duplicate_expense'
  | 'duplicate_payment'
  | 'overpayment'
  | 'unbilled_contract'
  | 'expense_spike'
  | 'large_manual_credit'
  | 'payroll_jump'
  | 'undocumented_expense';

export type Severity = 'high' | 'medium' | 'low';

export interface MoneyFinding {
  key: string;
  type: FindingType;
  severity: Severity;
  affectedIds: string[];
  amount: number;
  evidenceIds: string[];
  data: Record<string, string | number>;
  link: string;
}

export interface Outflow {
  category: string;
  kind: 'expense' | 'payroll';
  amount: number;
  share: number;
  average: number | null;
  entries: number;
}

export interface MoneyOverview {
  period: string;
  totals: { billed: number; paid: number; expenses: number; payroll: number; outflow: number; profit: number; cash: number };
  billed: boolean;
  outflows: Outflow[];
  trend: { period: string; paid: number; expenses: number; payroll: number }[];
  findings: MoneyFinding[];
  dismissed: (MoneyFinding & { note: string | null; dismissedAt: string })[];
  resolved: number;
}

export interface MoneySummary {
  headline: string;
  points: { tone: 'danger' | 'warning' | 'info' | 'success'; text: string }[];
  advice: string[];
  generatedAt: string;
}

export interface GymReport {
  split: 'train' | 'dev';
  seeds: [number, number];
  rows: { policy: string; episodes: number; precision: number; recall: number; f1: number; reward: number; cleanReward: number | null; cleanPass: number | null }[];
}

export const outflowLabel = (o: Pick<Outflow, 'category' | 'kind'>) => (o.kind === 'payroll' ? tr('Зарплаты менторов') : tr(o.category));

/** Title and sentence of a finding in the interface language. */
export function findingText(f: MoneyFinding): { title: string; text: string } {
  const d = f.data;
  const cat = tr(String(d.category ?? ''));
  switch (f.type) {
    case 'duplicate_expense':
      return {
        title: tr('Расход записан дважды'),
        text: tr('«{0}» по {1}: {2} записи с {3} по {4}. Лишние {5}.', cat, money(Number(d.each)), d.count, date(String(d.from), 'd MMMM'), date(String(d.to), 'd MMMM'), money(f.amount)),
      };
    case 'duplicate_payment':
      return {
        title: tr('Оплата внесена дважды'),
        text: tr('{0} оплаты по {1} за несколько дней по одному счёту. Семья переплатила {2}.', d.count, money(Number(d.each)), money(f.amount)),
      };
    case 'overpayment':
      return Number(d.cancelled)
        ? { title: tr('Оплата по отменённому счёту'), text: tr('По отменённому счёту принято {0} — верните деньги или перенесите на следующий счёт.', money(Number(d.paid))) }
        : { title: tr('Переплата по счёту'), text: tr('Начислено {0}, оплачено {1}. Переплата {2}.', money(Number(d.billed)), money(Number(d.paid)), money(f.amount)) };
    case 'unbilled_contract':
      return {
        title: tr('Договор без счёта'),
        text: tr('Договор действует с {0}, а счёта за этот месяц нет. Не выставлено {1}.', date(String(d.startDate), 'd MMM yyyy'), money(f.amount)),
      };
    case 'expense_spike':
      return Number(d.average)
        ? { title: tr('Резкий рост расходов'), text: tr('«{0}»: {1} против обычных {2} — в {3} раза больше.', cat, money(Number(d.current)), money(Number(d.average)), d.ratio) }
        : { title: tr('Новая крупная статья'), text: tr('«{0}»: сразу {1}, раньше таких расходов не было.', cat, money(Number(d.current))) };
    case 'large_manual_credit':
      return {
        title: tr('Крупная ручная скидка'),
        text: Number(d.price)
          ? tr('Перерасчёт семье на −{0} при цене {1} в месяц.', money(f.amount), money(Number(d.price)))
          : tr('Перерасчёт семье на −{0}.', money(f.amount)),
      };
    case 'payroll_jump':
      return {
        title: tr('Зарплата выше обычного'),
        text: tr('{0}: {1} против обычных {2}.', d.mentor ?? tr('Ментор'), money(Number(d.current)), money(Number(d.average))),
      };
    case 'undocumented_expense':
      return { title: tr('Крупный расход без комментария'), text: tr('«{0}» {1} от {2} — допишите, на что ушли деньги.', cat, money(f.amount), date(String(d.date), 'd MMMM')) };
  }
}
