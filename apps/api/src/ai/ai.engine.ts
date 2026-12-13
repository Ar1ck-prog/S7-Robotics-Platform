import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat, betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { demoJson } from './ai.demo';

/** What a structured request is for — the demo engine picks its canned answer by it; Claude ignores it. */
export type AiTask = 'briefing' | 'lesson' | 'outline' | 'slides' | 'contract' | 'review' | 'digest' | 'money';

export interface AiPrompt {
  /** Stable instructions: role, tone, rules. */
  system: string;
  /** Facts of this request. */
  prompt: string;
  /** How hard the model thinks: rewriting a note needs little, the daily briefing a bit more. */
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
  task?: AiTask;
}

/** A read-only function the assistant may call: it gets validated input and returns plain text for the model. */
export interface AgentTool<I extends Record<string, unknown> = Record<string, unknown>> {
  name: string;
  description: string;
  input: z.ZodType<I>;
  run(input: I): Promise<string>;
}

export interface AgentTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentRequest {
  system: string;
  messages: AgentTurn[];
  tools: AgentTool[];
  effort?: 'low' | 'medium' | 'high';
  /** cap of the final answer, tokens */
  maxTokens?: number;
}

export interface AgentResult {
  text: string;
  /** names of the tools the model called, in order */
  toolsUsed: string[];
  /** tokens of the whole tool loop, when the engine knows them */
  usage?: { inputTokens: number; outputTokens: number };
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
  /** A conversation in which the model may call the given tools (several rounds) before it answers. */
  agent(_r: AgentRequest): Promise<AgentResult> {
    throw new AiUnavailableError();
  }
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

/** A tool error goes back to the model as text, so it can explain or try another way instead of failing the chat. */
async function safeRun(t: AgentTool, input: Record<string, unknown>) {
  try {
    return await t.run(input);
  } catch (e) {
    return `Ошибка инструмента ${t.name}: ${(e as Error).message}`;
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

  /** The SDK tool runner runs the loop: call tools → feed results back → until the model answers in text. */
  async agent(r: AgentRequest): Promise<AgentResult> {
    const toolsUsed: string[] = [];
    const tools = r.tools.map((t) =>
      betaZodTool({
        name: t.name,
        description: t.description,
        inputSchema: t.input as z.ZodObject,
        run: async (input) => {
          toolsUsed.push(t.name);
          // the runner parsed the input; re-validate so a silently truncated object never reaches a query
          const parsed = t.input.safeParse(input);
          return parsed.success ? safeRun(t, parsed.data) : `Неверные параметры для ${t.name}: ${parsed.error.message}`;
        },
      }),
    );
    const final = await this.client.beta.messages.toolRunner({
      model: this.model,
      max_tokens: r.maxTokens ?? 16000,
      max_iterations: 8,
      system: r.system,
      messages: r.messages.map((m) => ({ role: m.role, content: m.content })),
      tools,
      output_config: { effort: r.effort ?? 'medium' },
    });
    this.usage('agent', final);
    if (final.stop_reason === 'refusal') throw new AiRefusalError();
    const text = final.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('')
      .trim();
    if (!text) throw new AiRefusalError();
    return { text, toolsUsed, usage: { inputTokens: final.usage.input_tokens, outputTokens: final.usage.output_tokens } };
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

  /** Picks tools by keywords of the last question, runs them and shows what they found. */
  async agent(r: AgentRequest): Promise<AgentResult> {
    const q = (r.messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').toLowerCase();
    const want: [RegExp, string][] = [
      [/долг|долж/, 'get_debts'],
      [/оплат|счёт|счет/, 'get_payment_statistics'],
      [/групп|заполн|мест/, 'get_groups'],
      [/расписан|завтра|сегодня|занят|недел/, 'get_schedule'],
      [/заявк|лид|пробн/, 'get_leads'],
      [/урок\s*\d+|методик/, 'get_methodology'],
      [/куда.{0,12}(уход|ушл|трат)|утечк|подозрит|расхожд|переплат|дубл|двойн/, 'get_money_watch'],
      [/деньг|прибыл|выручк|расход|финанс/, 'get_finance_summary'],
      [/посещ|пропуск/, 'get_attendance_statistics'],
      [/ученик|ребён|ребен|найди|найти/, 'get_students'],
    ];
    const names = want.filter(([re]) => re.test(q)).map(([, n]) => n);
    // only tools the data-access gate offered can be picked
    const offered = new Set(r.tools.map((t) => t.name));
    const picked = (names.length ? names : ['get_groups']).filter((n) => offered.has(n)).slice(0, 2);
    const parts: string[] = [];
    for (const name of picked) {
      const tool = r.tools.find((t) => t.name === name);
      if (!tool) continue;
      const name0 =
        q
          .replace(/найди|найти|ученик[а-я]*|ребён[а-я]*|ребен[а-я]*|[?.,!]/g, ' ')
          .trim()
          .split(/\s+/)[0] ?? '';
      const input: Record<string, unknown> =
        name === 'get_students' && name0.length >= 2
          ? { query: name0 }
          : name === 'get_methodology' && /урок\s*\d+/.test(q)
            ? { number: Number(/урок\s*(\d+)/.exec(q)?.[1]) }
            : {};
      const parsed = tool.input.safeParse(input);
      parts.push(parsed.success ? await safeRun(tool, parsed.data) : `(${name}: не хватает данных для демо)`);
    }
    return {
      text: `${parts.join('\n\n')}\n\n_Демо-режим ИИ: ответ собран из данных центра по шаблону. С ключом Claude ассистент будет рассуждать и отвечать своими словами._`,
      toolsUsed: picked,
    };
  }

  async json<T>(p: AiPrompt, schema: z.ZodType<T>): Promise<T> {
    if (p.task && p.task !== 'briefing') return schema.parse(demoJson(p.task, p.prompt));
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
