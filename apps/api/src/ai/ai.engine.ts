import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { Logger } from '@nestjs/common';
import { z } from 'zod';

export interface AiPrompt {
  /** Stable instructions: role, tone, rules. */
  system: string;
  /** Facts of this request. */
  prompt: string;
  /** How hard the model thinks: rewriting a note needs little, the daily briefing a bit more. */
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
}

export class AiUnavailableError extends Error {}
export class AiRefusalError extends Error {}

/**
 * The language model behind the AI features. The app talks to this class only,
 * so tests swap in a fake and the vendor stays in one file.
 */
export abstract class AiEngine {
  abstract readonly available: boolean;
  abstract text(p: AiPrompt): Promise<string>;
  abstract json<T>(p: AiPrompt, schema: z.ZodType<T>): Promise<T>;
}

/** No API key on the server: every AI feature is hidden. */
export class DisabledAiEngine extends AiEngine {
  readonly available = false;
  text(): Promise<string> {
    throw new AiUnavailableError();
  }
  json<T>(): Promise<T> {
    throw new AiUnavailableError();
  }
}

/** Claude through the official SDK. Refusals fall back server-side to the model Anthropic recommends. */
export class AnthropicAiEngine extends AiEngine {
  readonly available = true;
  private readonly client: Anthropic;
  private readonly log = new Logger('AI');

  constructor(
    apiKey: string,
    private readonly model: string,
    /** tests pass a fake `fetch` */
    options: Partial<ConstructorParameters<typeof Anthropic>[0]> = {},
  ) {
    super();
    this.client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2, ...options });
  }

  private params(p: AiPrompt) {
    return {
      model: this.model,
      max_tokens: p.maxTokens ?? 8000,
      system: p.system,
      messages: [{ role: 'user' as const, content: p.prompt }],
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default' as const,
    };
  }

  private usage(kind: string, r: { usage: { input_tokens: number; output_tokens: number }; model: string }) {
    this.log.log(`${kind}: ${r.model}, ${r.usage.input_tokens} in / ${r.usage.output_tokens} out`);
  }

  async text(p: AiPrompt): Promise<string> {
    const r = await this.client.beta.messages.create({ ...this.params(p), output_config: { effort: p.effort ?? 'low' } });
    this.usage('text', r);
    if (r.stop_reason === 'refusal') throw new AiRefusalError();
    const out = r.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('')
      .trim();
    if (!out) throw new AiRefusalError();
    return out;
  }

  async json<T>(p: AiPrompt, schema: z.ZodType<T>): Promise<T> {
    const r = await this.client.beta.messages.parse({
      ...this.params(p),
      output_config: { effort: p.effort ?? 'medium', format: betaZodOutputFormat(schema) },
    });
    this.usage('json', r);
    if (r.stop_reason === 'refusal' || !r.parsed_output) throw new AiRefusalError();
    return r.parsed_output as T;
  }
}

/**
 * Local demo without a key (AI_DEMO=true, never in production): canned but plausible answers,
 * so the screens can be tried and browser-tested before the centre connects Claude.
 */
export class DemoAiEngine extends AiEngine {
  readonly available = true;

  async text(p: AiPrompt): Promise<string> {
    const notes = /Заметки ментора:\n([\s\S]*)$/.exec(p.prompt)?.[1]?.trim();
    if (notes) {
      const topic = /Тема урока: (.+)/.exec(p.prompt)?.[1];
      const n = notes.charAt(0).toUpperCase() + notes.slice(1).replace(/[.\s]+$/, '');
      return `${topic ? `Сегодня разбирали тему «${topic}». ` : ''}${n}. Ребята работали с интересом и помогали друг другу. Спасибо, что вы с нами! (Демо-режим ИИ — с ключом Claude текст будет живым.)`;
    }
    const parent = /Родитель: (\S+)/.exec(p.prompt)?.[1];
    const center = /Центр: ([^,\n]+)/.exec(p.prompt)?.[1] ?? 'наш центр';
    return `Здравствуйте${parent && parent !== 'имя' ? `, ${parent}` : ''}! Это ${center}. Спасибо, что обратились к нам 🙂 Приглашаем на бесплатное пробное занятие — подскажите, какие дни вам удобны? (Демо-режим ИИ.)`;
  }

  async json<T>(p: AiPrompt, schema: z.ZodType<T>): Promise<T> {
    const num = (re: RegExp) => Number(re.exec(p.prompt)?.[1] ?? 0);
    const debtors = num(/Должники с просрочкой: (\d+)/);
    const leads = num(/ждут ответа больше суток (\d+)/);
    const absent = num(/несколько занятий подряд: (\d+)/);
    const lang = /Язык ответа: (казах|англ)/.exec(p.system)?.[1];
    const T = lang === 'казах' ? DEMO_KK : lang === 'англ' ? DEMO_EN : DEMO_RU;
    return schema.parse({
      headline: T.headline,
      items: [
        { tone: debtors ? 'danger' : 'success', title: T.payTitle, text: debtors ? T.pay(debtors) : T.payOk, link: '/admin/finance' },
        { tone: leads ? 'warning' : 'info', title: T.leadTitle, text: leads ? T.lead(leads) : T.leadOk, link: '/admin/leads' },
        { tone: absent ? 'warning' : 'success', title: T.attTitle, text: absent ? T.att(absent) : T.attOk, link: '/admin' },
      ],
    });
  }
}

/** Demo briefing texts in the three interface languages. */
const DEMO_RU = {
  headline: 'Демо-сводка: так будет выглядеть утренний разбор от ИИ',
  payTitle: 'Оплаты',
  pay: (n: number) => `Просрочка у ${n} семей — стоит напомнить сегодня.`,
  payOk: 'Просроченных оплат нет.',
  leadTitle: 'Заявки',
  lead: (n: number) => `${n} заявок ждут ответа больше суток.`,
  leadOk: 'Все новые заявки в работе.',
  attTitle: 'Посещаемость',
  att: (n: number) => `${n} детей пропускают подряд — позвоните родителям.`,
  attOk: 'Пропусков подряд нет.',
};
const DEMO_KK: typeof DEMO_RU = {
  headline: 'Демо-шолу: ЖИ-дің таңғы талдауы осылай көрінеді',
  payTitle: 'Төлемдер',
  pay: (n) => `${n} отбасының төлемі кешіктірілген — бүгін еске салған жөн.`,
  payOk: 'Мерзімі өткен төлемдер жоқ.',
  leadTitle: 'Өтінімдер',
  lead: (n) => `${n} өтінім бір тәуліктен астам жауап күтуде.`,
  leadOk: 'Барлық жаңа өтінімдер жұмыста.',
  attTitle: 'Қатысу',
  att: (n) => `${n} бала қатарынан жіберіп жүр — ата-аналарына қоңырау шалыңыз.`,
  attOk: 'Қатарынан жіберулер жоқ.',
};
const DEMO_EN: typeof DEMO_RU = {
  headline: 'Demo summary: this is how the AI morning briefing will look',
  payTitle: 'Payments',
  pay: (n) => `${n} families are overdue — worth a reminder today.`,
  payOk: 'No overdue payments.',
  leadTitle: 'Leads',
  lead: (n) => `${n} leads have waited over a day for a reply.`,
  leadOk: 'All new leads are being handled.',
  attTitle: 'Attendance',
  att: (n) => `${n} children are missing lessons in a row — call their parents.`,
  attOk: 'No repeated absences.',
};
