import { Injectable } from '@nestjs/common';
import { MoneyWatchService, type MoneyOverview } from '../money-watch/money-watch.service';
import { MoneySummarySchema } from './ai.schemas';
import { AiService, type BriefingLang } from './ai.service';
import { tenge } from '../common/money-format';

const LANGUAGE: Record<BriefingLang, string> = {
  ru: 'Язык ответа: русский.',
  kk: 'Язык ответа: казахский (қазақ тілі, кириллица).',
  en: 'Язык ответа: английский.',
};

const SYSTEM = `Ты финансовый помощник директора детского центра робототехники. Тебе дают сводку месяца: куда ушли деньги
(статьи расходов и зарплаты против среднего за прошлые месяцы), сколько пришло, и находки автоматической проверки.
Объясни коротко и по-человечески: куда уходят деньги, что изменилось, что проверить в первую очередь и где можно сэкономить.
Только цифры из запроса, ничего не выдумывай. Находки — это вопросы к записям, а не обвинения: «стоит проверить», а не «украли».
Если данных мало (расходы не заводят) — так и скажи и посоветуй заводить расходы с комментариями.`;

/** Facts for the model: categories and sums only — no names, no phones, no ids. */
export function moneyFacts(o: MoneyOverview): string {
  const label = (c: string) => (c === 'payroll' ? 'Зарплаты менторов' : c);
  const top = o.outflows[0];
  return [
    `Месяц: ${o.period.slice(0, 7)}`,
    `Начислено семьям: ${tenge(o.totals.billed)}${o.billed ? '' : ' (счета за месяц ещё не выставлены)'}`,
    `Пришло оплат: ${tenge(o.totals.paid)}`,
    `Ушло всего: ${tenge(o.totals.outflow)} (расходы ${tenge(o.totals.expenses)}, зарплаты ${tenge(o.totals.payroll)})`,
    `Прибыль по начислению: ${tenge(o.totals.profit)}; живыми деньгами (пришло − ушло): ${tenge(o.totals.cash)}`,
    `Больше всего: ${top ? label(top.category) : 'нет данных'}`,
    `Куда ушли деньги:`,
    ...o.outflows.map(
      (f) =>
        `- ${label(f.category)}: ${tenge(f.amount)} (${Math.round(f.share * 100)}% всех трат)${f.average !== null ? `, обычно ${tenge(f.average)}` : ', истории нет'}`,
    ),
    `Динамика (месяц: пришло / расходы / зарплаты): ${o.trend.map((t) => `${t.period.slice(0, 7)}: ${tenge(t.paid)} / ${tenge(t.expenses)} / ${tenge(t.payroll)}`).join('; ')}`,
    `Находок к проверке: ${o.findings.length}`,
    ...o.findings.slice(0, 12).map((f) => `- [${f.severity}] ${f.text}`),
    o.dismissed.length ? `Уже проверено администратором: ${o.dismissed.length}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** «Объясни, куда уходят деньги» — the AI summary on the money-watch page. Cached for an hour per month and language. */
@Injectable()
export class AiMoneyService {
  private cache = new Map<string, { at: number; key: string; data: unknown }>();

  constructor(
    private readonly ai: AiService,
    private readonly watch: MoneyWatchService,
  ) {}

  async summary(period: string, lang: BriefingLang = 'ru', refresh = false) {
    const o = await this.watch.overview(period);
    const facts = moneyFacts(o);
    const id = `${period}:${lang}`;
    const hit = this.cache.get(id);
    if (!refresh && hit && hit.key === facts && Date.now() - hit.at < 3600_000) return hit.data;
    const out = await this.ai.structured({ system: `${SYSTEM}\n${LANGUAGE[lang]}`, prompt: facts, effort: 'medium', task: 'money' }, MoneySummarySchema);
    const data = { headline: out.headline.trim(), points: out.points.slice(0, 5), advice: out.advice.slice(0, 3), generatedAt: new Date().toISOString() };
    this.cache.set(id, { at: Date.now(), key: facts, data });
    return data;
  }
}
