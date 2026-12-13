import { z } from 'zod';
import type { AgentTool } from '../../ai/ai.engine';
import { monthBounds } from '../../common/time';
import { detect } from '../detectors';
import { FINDING_TYPES, type Books } from '../money-watch.types';
import type { Claim } from './evaluator';
import type { Episode } from './generator';

/**
 * Training gym, part 3: the environment an AI agent works in, and the baseline policies.
 *
 * The agent sees the books only through read tools (every call is an inspection step and costs a little reward)
 * and ends the episode with `submit_findings`. Plug any model in through `inspectionTools` — `npm run ai:gym -- --llm`
 * runs Claude on it when ANTHROPIC_API_KEY is set; the deterministic detector is the baseline to beat.
 */

export interface PolicyResult {
  claims: Claim[];
  steps: number;
}
export type Policy = (episode: Episode) => Promise<PolicyResult> | PolicyResult;

const MAX_ROWS = 200;
const rows = (xs: object[]) =>
  xs.length
    ? xs
        .slice(0, MAX_ROWS)
        .map((x) => JSON.stringify(x))
        .join('\n') + (xs.length > MAX_ROWS ? `\n… ещё ${xs.length - MAX_ROWS}` : '')
    : 'нет записей';

export const AGENT_SYSTEM = `Ты аудитор детского центра робототехники. Перед тобой книги одного месяца: расходы, счета семьям, оплаты, договоры, перерасчёты, зарплаты (суммы в тиынах, 1 ₸ = 100).
Найди ошибки и подозрительные места и сдай их одним вызовом submit_findings. Типы:
- duplicate_expense: один расход записан дважды (та же статья и сумма в пределах 3 дней); affectedIds = id всех копий, amount = лишняя сумма.
- duplicate_payment: оплата по счёту внесена дважды и счёт переплачен; affectedIds = id повторных оплат, amount = переплата из-за повтора.
- overpayment: по счёту оплачено больше начисленного (не из-за повтора); affectedIds = [id счёта], amount = переплата.
- unbilled_contract: договор действовал в месяце, а счёта за месяц нет; affectedIds = [id договора], amount = месячная цена.
- expense_spike: статья расходов больше чем вдвое выше среднего за прошлые месяцы и на 20 000 ₸+; affectedIds = [название статьи], amount = месяц минус среднее (без двойных записей).
- large_manual_credit: ручной перерасчёт-скидка от 10 000 ₸ или от половины месячной цены; affectedIds = [id перерасчёта], amount = размер скидки.
- payroll_jump: зарплата больше чем в 1,5 раза выше средней и на 30 000 ₸+; affectedIds = [id начисления зарплаты], amount = рост над средним.
- undocumented_expense: расход от 50 000 ₸ без комментария, который не повторяется помесячно; affectedIds = [id расхода], amount = сумма.
Ловушки: аренда одной суммой каждый месяц, оплата двумя равными половинами, мелкие скидки, колебания ±15 % — это норма.
Каждый запрос к книгам стоит немного награды; ложное обвинение стоит дороже пропуска. Если всё чисто — сдай пустой список.`;

/** Read tools over one episode's books + the submit tool. `onStep` counts inspections; `onSubmit` receives the claims. */
export function inspectionTools(books: Books, onStep: () => void, onSubmit: (c: Claim[]) => void): AgentTool[] {
  const { from, to } = monthBounds(books.period);
  const t = <S extends z.ZodObject>(name: string, description: string, input: S, run: (i: z.infer<S>) => string): AgentTool =>
    ({
      name,
      description,
      input,
      run: async (i: z.infer<S>) => {
        if (name !== 'submit_findings') onStep();
        return run(i);
      },
    }) as unknown as AgentTool;
  return [
    t('overview', 'Месяц, прошлые месяцы, число записей и суммы расходов по статьям за каждый месяц.', z.object({}), () => {
      const months = [books.period, ...books.history];
      const cats = [...new Set(books.expenses.map((e) => e.category))];
      const table = cats.map(
        (c) =>
          `${c}: ${months.map((m) => books.expenses.filter((e) => e.category === c && e.date >= m && e.date <= monthBounds(m).to).reduce((s, e) => s + e.amount, 0)).join(' | ')}`,
      );
      return [
        `Месяц: ${books.period}; прошлые: ${books.history.join(', ')}`,
        `Записей: расходов ${books.expenses.length}, счетов ${books.invoices.length}, оплат ${books.payments.length}, договоров ${books.contracts.length}, перерасчётов ${books.recalcs.length}, зарплат ${books.payrolls.length}`,
        `Расходы по статьям (${months.join(' | ')}):`,
        ...table,
      ].join('\n');
    }),
    t(
      'expenses',
      'Расходы (id, статья, сумма, дата, комментарий). По умолчанию — текущий месяц.',
      z.object({ category: z.string().optional(), allMonths: z.boolean().optional() }),
      (i) => rows(books.expenses.filter((e) => (i.allMonths || (e.date >= from && e.date <= to)) && (!i.category || e.category === i.category))),
    ),
    t('invoices', 'Счета семьям за месяц (id, договор, период, сумма, статус).', z.object({}), () => rows(books.invoices)),
    t('payments', 'Оплаты (id, счёт, сумма, дата). Можно по одному счёту.', z.object({ invoiceId: z.string().optional() }), (i) =>
      rows(books.payments.filter((p) => !i.invoiceId || p.invoiceId === i.invoiceId)),
    ),
    t('contracts', 'Договоры (id, начало, конец, месячная цена).', z.object({}), () => rows(books.contracts)),
    t('recalcs', 'Перерасчёты месяца (id, договор, причина, сумма, дата, автоматический ли).', z.object({}), () => rows(books.recalcs)),
    t('payroll', 'Зарплаты менторов по месяцам (id, ментор, период, сумма).', z.object({ mentorId: z.string().optional() }), (i) =>
      rows(books.payrolls.filter((p) => !i.mentorId || p.mentorId === i.mentorId)),
    ),
    t(
      'submit_findings',
      'Сдать находки и закончить проверку. Пустой список — книги чистые.',
      z.object({
        findings: z.array(
          z.object({
            type: z.enum(FINDING_TYPES),
            affectedIds: z.array(z.string()).min(1),
            amount: z.number().int().describe('тиыны'),
            evidenceIds: z.array(z.string()).min(1),
          }),
        ),
      }),
      (i) => {
        onSubmit(i.findings);
        return `Принято находок: ${i.findings.length}. Проверка закончена — ответь одним словом «готово».`;
      },
    ),
  ];
}

/* ---------- baseline policies ---------- */

/** The production detector: reads all books once per rule. */
export const detectorPolicy: Policy = (e) => ({ claims: detect(e.books), steps: 8 });

/** Says nothing. Perfect on clean books, useless otherwise. */
export const silentPolicy: Policy = () => ({ claims: [], steps: 0 });

/** Accuses everything that moves — the precision trap. */
export const flagAllPolicy: Policy = (e) => {
  const { from, to } = monthBounds(e.books.period);
  const claims: Claim[] = [
    ...e.books.expenses
      .filter((x) => x.date >= from && x.date <= to)
      .map((x) => ({ type: 'undocumented_expense' as const, affectedIds: [x.id], amount: x.amount, evidenceIds: [x.id] })),
    ...e.books.invoices.map((x) => ({ type: 'overpayment' as const, affectedIds: [x.id], amount: 0, evidenceIds: [x.id] })),
    ...e.books.recalcs.map((x) => ({ type: 'large_manual_credit' as const, affectedIds: [x.id], amount: -x.amount, evidenceIds: [x.id] })),
  ];
  return { claims, steps: 1 };
};

/** Knows the answer — the ceiling. */
export const oraclePolicy: Policy = (e) => ({ claims: e.truth.map((t) => ({ ...t, evidenceIds: t.affectedIds })), steps: 0 });

export const POLICIES: Record<string, Policy> = { detector: detectorPolicy, silent: silentPolicy, flag_all: flagAllPolicy, oracle: oraclePolicy };
