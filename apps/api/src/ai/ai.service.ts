import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AccessService } from '../access/access.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { LessonStatus } from '../center/center.entities';
import { Actor } from '../common/actor';
import { localDate, localTime, todayLocal } from '../common/time';
import { SettingsService } from '../settings/settings.service';
import { Role } from '../users/user.entity';
import { AiEngine, AiRefusalError, AiUnavailableError, type AgentRequest, type AgentResult, type AiPrompt } from './ai.engine';

/** Only the first name leaves the server: no surnames, phones or birth dates go to the model. */
export const firstName = (full: string | null | undefined) => (full ?? '').trim().split(/\s+/)[0] ?? '';

const tenge = (tiyn: number) => `${Math.round(tiyn / 100).toLocaleString('ru-RU')} ₸`;

const BRIEFING_LINKS = [
  '/admin',
  '/admin/finance',
  '/admin/leads',
  '/admin/schedule',
  '/admin/groups',
  '/admin/tasks',
  '/admin/contracts',
  '/admin/students',
  '/admin/inventory',
] as const;

export const BriefingSchema = z.object({
  headline: z.string().describe('Одна фраза: главное на сегодня'),
  items: z
    .array(
      z.object({
        tone: z.enum(['danger', 'warning', 'info', 'success']),
        title: z.string().describe('2–5 слов'),
        text: z.string().describe('Одно-два предложения: что происходит и что сделать'),
        link: z.enum(BRIEFING_LINKS).nullable().describe('Раздел, где это делается'),
      }),
    )
    .describe('3–5 пунктов, самое важное первым'),
});
export type Briefing = z.infer<typeof BriefingSchema> & { generatedAt: string };

export type LeadGoal = 'auto' | 'first_contact' | 'trial_invite' | 'trial_reminder' | 'after_trial' | 'follow_up';

const FEEDBACK_SYSTEM = `Ты помогаешь ментору детского центра робототехники писать отчёт родителям после урока.
Ментор даёт короткие заметки. Преврати их в тёплое, живое сообщение на русском языке.

Правила:
- Только факты из заметок и сведений об уроке. Ничего не придумывай: ни достижений, ни оценок, ни событий.
- 3–6 предложений, без заголовков, списков, эмодзи и markdown. Обычный текст, который приятно прочитать с телефона.
- Начни с того, что делали на уроке. Если в заметках есть трудности — скажи о них бережно и предложи, чем помочь дома.
- Если есть домашнее задание — закончи им.
- Обращайся к родителям на «вы». Не подписывайся и не здоровайся длинно.
- Ответь только текстом отчёта.`;

const LEAD_SYSTEM = `Ты администратор детского центра робототехники и пишешь родителю в WhatsApp.
Напиши короткое дружелюбное сообщение на русском языке: 2–5 предложений, без markdown и без списков, допускается одно уместное эмодзи.
Используй только сведения из запроса, не обещай скидок, цен и дат, которых нет в сведениях.
Обращайся на «вы» и по имени, если оно известно. Закончи понятным следующим шагом (вопрос или предложение).
Ответь только текстом сообщения.`;

const BRIEFING_SYSTEM = `Ты помощник администратора детского центра робототехники. По цифрам центра составь утреннюю сводку: что важно сегодня и что сделать.
Пиши коротко и по делу, как опытный управляющий. Не пересказывай все цифры — выбери главное.
Опасное (долги, просроченное, дети, которые пропускают) — первым. Хорошие новости — одним пунктом в конце, если они есть.
Используй только данные из запроса, ничего не придумывай.`;

export type BriefingLang = 'ru' | 'kk' | 'en';
/** The admin reads the briefing in the interface language; the facts stay in Russian. */
const BRIEFING_LANGUAGE: Record<BriefingLang, string> = {
  ru: 'Язык ответа: русский.',
  kk: 'Язык ответа: казахский (қазақ тілі, кириллица). Заголовки и текст пунктов — только по-казахски.',
  en: 'Язык ответа: английский (British English). Заголовки и текст пунктов — только по-английски.',
};

@Injectable()
export class AiService {
  /** per interface language: the same briefing is shared by every admin reading in that language */
  private briefingCache = new Map<BriefingLang, { key: string; at: number; data: Briefing }>();

  constructor(
    private readonly engine: AiEngine,
    private readonly settings: SettingsService,
    private readonly access: AccessService,
    private readonly analytics: AnalyticsService,
    private readonly ds: DataSource,
  ) {}

  async status() {
    // configured: the server has a key; enabled: and admins have not switched it off
    return { enabled: this.engine.available && (await this.settings.get('ai.enabled')), configured: this.engine.available };
  }

  private async ensureEnabled() {
    if (!(await this.status()).enabled) throw new ServiceUnavailableException('ИИ-помощник выключен');
  }

  /** Turns vendor errors into messages for the user. */
  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new ServiceUnavailableException('ИИ-помощник выключен');
      if (e instanceof AiRefusalError) throw new UnprocessableEntityException('ИИ не смог подготовить текст — напишите своими словами');
      if (e instanceof Anthropic.APIError) throw new BadGatewayException('ИИ сейчас недоступен, попробуйте через минуту');
      throw e;
    }
  }

  /** Structured answer for the AI studio (methodology, contracts, digests): checks the switch and maps vendor errors. */
  async structured<T>(p: AiPrompt, schema: z.ZodType<T>): Promise<T> {
    await this.ensureEnabled();
    return this.run(() => this.engine.json(p, schema));
  }

  /** A tool-using conversation (the assistant). */
  async converse(r: AgentRequest): Promise<AgentResult> {
    await this.ensureEnabled();
    return this.run(() => this.engine.agent(r));
  }

  // ---------- report to parents ----------

  async feedbackDraft(actor: Actor, lessonId: string, dto: { notes: string; studentId?: string; skillIds?: string[] }) {
    await this.ensureEnabled();
    const lesson = await this.access.assertLesson(actor, lessonId);
    if (lesson.status === LessonStatus.CANCELLED) throw new BadRequestException('Занятие отменено');
    if (actor.role !== Role.ADMIN && Date.now() < lesson.startsAt.getTime() - 30 * 60_000)
      throw new ForbiddenException('Фидбэк пишется во время или после занятия');

    const [info] = await this.ds.query(
      `SELECT c.name AS course, c.direction, ml.topic, ml.parent_summary AS "parentSummary", ml.homework
         FROM groups g JOIN courses c ON c.id = g.course_id
         LEFT JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = $2 AND ml.deleted_at IS NULL
        WHERE g.id = $1`,
      [lesson.groupId, lesson.programNumber],
    );
    const skills: { name: string }[] = dto.skillIds?.length
      ? await this.ds.query(`SELECT name FROM skills WHERE id = ANY($1) ORDER BY name`, [dto.skillIds])
      : [];

    let about = 'Отчёт общий: его прочитают родители всех детей группы, поэтому без имён детей.';
    if (dto.studentId) {
      if (!(await this.access.canSeeStudent(actor, dto.studentId))) throw new ForbiddenException('Нет доступа к ученику');
      const [s] = await this.ds.query(
        `SELECT s.full_name AS "fullName", a.status FROM students s LEFT JOIN attendance a ON a.student_id = s.id AND a.lesson_id = $2 WHERE s.id = $1`,
        [dto.studentId, lessonId],
      );
      if (!s) throw new NotFoundException('Ученик не найден');
      const att: Record<string, string> = { present: 'был на уроке', late: 'опоздал', absent: 'пропустил урок', excused: 'пропустил по уважительной причине' };
      about = `Личная заметка для родителей ребёнка по имени ${firstName(s.fullName)}${s.status ? ` (${att[s.status] ?? s.status})` : ''}. Пиши о нём, а не о группе.`;
    }

    const facts = [
      `Курс: ${info?.course ?? '—'}${info?.direction ? ` (${info.direction})` : ''}`,
      info?.topic && `Тема урока: ${info.topic}`,
      info?.parentSummary && `Что дети узнали (из программы): ${info.parentSummary}`,
      info?.homework && `Домашнее задание: ${info.homework}`,
      skills.length && `Отмеченные навыки: ${skills.map((s) => s.name).join(', ')}`,
      about,
      `Заметки ментора:\n${dto.notes.trim()}`,
    ].filter(Boolean);

    const text = await this.run(() => this.engine.text({ system: FEEDBACK_SYSTEM, prompt: facts.join('\n'), effort: 'low' }));
    return { text: text.slice(0, dto.studentId ? 3000 : 5000) };
  }

  // ---------- reply to an enquiry ----------

  async leadReply(leadId: string, goal: LeadGoal = 'auto') {
    await this.ensureEnabled();
    const [lead] = await this.ds.query(
      `SELECT l.name, l.child_name AS "childName", l.child_age AS "childAge", l.source, l.status, l.comment,
              c.name AS course, c.direction, ls.starts_at AS "trialAt", g.name AS "trialGroup"
         FROM leads l
         LEFT JOIN courses c ON c.id = l.course_id
         LEFT JOIN lessons ls ON ls.id = l.trial_lesson_id AND ls.deleted_at IS NULL
         LEFT JOIN groups g ON g.id = ls.group_id
        WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [leadId],
    );
    if (!lead) throw new NotFoundException('Заявка не найдена');
    const trialAt: Date | null = lead.trialAt ? new Date(lead.trialAt) : null;
    if (goal === 'auto') {
      goal =
        lead.status === 'new'
          ? 'first_contact'
          : lead.status === 'contacted'
            ? 'trial_invite'
            : lead.status === 'trial'
              ? trialAt && trialAt.getTime() > Date.now()
                ? 'trial_reminder'
                : 'after_trial'
              : 'follow_up';
    }
    const GOALS: Record<Exclude<LeadGoal, 'auto'>, string> = {
      first_contact: 'Первый ответ на заявку: поблагодарить, коротко рассказать о занятиях и предложить бесплатное пробное занятие.',
      trial_invite: 'Пригласить на пробное занятие и спросить, какие дни и время удобны.',
      trial_reminder: 'Напомнить о пробном занятии: когда и что взять с собой (ничего не нужно, всё дадим).',
      after_trial: 'Спросить, как ребёнку пробное занятие, и предложить записаться в группу.',
      follow_up: 'Мягко напомнить о себе спустя время и предложить вернуться к занятиям, без давления.',
    };
    const [centerName, req] = await Promise.all([this.settings.get('center.name'), this.settings.get('center.requisites')]);
    const facts = [
      `Задача: ${GOALS[goal]}`,
      `Центр: ${centerName}${req.address ? `, адрес: ${req.address}` : ''}`,
      `Родитель: ${firstName(lead.name) || 'имя неизвестно'}`,
      lead.childName && `Ребёнок: ${firstName(lead.childName)}${lead.childAge ? `, ${lead.childAge} лет` : ''}`,
      !lead.childName && lead.childAge && `Возраст ребёнка: ${lead.childAge} лет`,
      lead.course && `Интересует курс: ${lead.course}${lead.direction ? ` (${lead.direction})` : ''}`,
      lead.source && `Откуда пришла заявка: ${lead.source}`,
      trialAt && `Пробное занятие: ${localDate(trialAt)} в ${localTime(trialAt)}${lead.trialGroup ? `, группа «${lead.trialGroup}»` : ''}`,
      lead.comment && `Заметка администратора: ${String(lead.comment).slice(0, 500)}`,
    ].filter(Boolean);

    const text = await this.run(() => this.engine.text({ system: LEAD_SYSTEM, prompt: facts.join('\n'), effort: 'low' }));
    return { goal, text: text.slice(0, 2000) };
  }

  // ---------- morning briefing ----------

  /** Numbers of the centre, no names: the model sees counts and sums only. */
  async briefingFacts() {
    const today = todayLocal();
    const period = `${today.slice(0, 7)}-01`;
    const d = await this.analytics.dashboard({ period });
    const [ops] = await this.ds.query(
      `SELECT
         (SELECT count(*)::int FROM lessons WHERE deleted_at IS NULL AND status <> 'cancelled' AND (starts_at AT TIME ZONE 'Asia/Almaty')::date = $1) AS "lessonsToday",
         (SELECT count(*)::int FROM lessons l WHERE l.deleted_at IS NULL AND l.status = 'planned' AND l.starts_at < now() - interval '2 hours' AND l.starts_at > now() - interval '7 days') AS "unmarkedLessons",
         (SELECT count(*)::int FROM lessons l WHERE l.deleted_at IS NULL AND l.status = 'done' AND l.feedback_sent_at IS NULL AND l.starts_at > now() - interval '3 days') AS "noFeedback",
         (SELECT count(*)::int FROM leads WHERE deleted_at IS NULL AND status = 'new' AND created_at < now() - interval '1 day') AS "staleLeads",
         (SELECT count(*)::int FROM leads WHERE deleted_at IS NULL AND status = 'new') AS "newLeads",
         (SELECT count(*)::int FROM inventory_items WHERE deleted_at IS NULL AND condition IN ('repair', 'broken')) AS "inventoryRepair",
         (SELECT count(*)::int FROM inventory_items WHERE deleted_at IS NULL AND condition <> 'written_off' AND min_quantity IS NOT NULL AND quantity <= min_quantity) AS "inventoryLow",
         (SELECT count(*)::int FROM inventory_moves WHERE deleted_at IS NULL AND kind = 'report' AND NOT resolved) AS "inventoryReports"`,
      [today],
    );
    const prev = d.trend.at(-2);
    const lowFill = d.groups.filter((g) => g.capacity && g.students / g.capacity < 0.5).length;
    const full = d.groups.filter((g) => g.capacity && g.students >= g.capacity).length;
    const a = d.attention;
    return [
      `Сегодня ${today}. Занятий сегодня: ${ops.lessonsToday}.`,
      `Ученики: ${d.people.students} активных, групп ${d.people.groups}; новых в этом месяце ${d.people.newStudents}, ушли ${d.people.leftStudents}.`,
      `Посещаемость за месяц: ${d.attendancePct ?? 'нет данных'}%.`,
      `Деньги за месяц: начислено ${tenge(d.money.billed)}, оплачено ${tenge(d.money.paid)}, долг ${tenge(d.money.debt)}, из него просрочено ${tenge(d.money.overdue)}; прибыль ${tenge(d.money.profit)}.`,
      prev && `Прошлый месяц: начислено ${tenge(prev.billed)}, прибыль ${tenge(prev.profit)}.`,
      `Должники с просрочкой: ${a.debtors.length} семей на ${tenge(a.debtors.reduce((s: number, x: { debt: number }) => s + x.debt, 0))}. Счетов к оплате в ближайшие 7 дней: ${a.dueSoon.length}.`,
      `Дети, пропустившие несколько занятий подряд: ${a.absences.length}.`,
      `Договоры, которые скоро заканчиваются: ${a.expiring.length}. Просроченные задачи менторов: ${a.tasks.length}.`,
      `Прошедшие занятия без отметки посещаемости (7 дней): ${ops.unmarkedLessons}. Проведённые занятия без отчёта родителям (3 дня): ${ops.noFeedback}.`,
      `Заявки: новых ${ops.newLeads}, из них ждут ответа больше суток ${ops.staleLeads}; в работе ${d.leads.open}; конверсия месяца ${d.leads.conversionPct ?? '—'}%.`,
      `Группы: заполнены меньше чем наполовину ${lowFill}, полностью заполнены ${full}.`,
      `Инвентарь: в ремонте или сломано ${ops.inventoryRepair} позиций, заканчивается ${ops.inventoryLow}, необработанных сообщений о поломках от менторов ${ops.inventoryReports}.`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  async briefing(refresh = false, lang: BriefingLang = 'ru'): Promise<Briefing> {
    await this.ensureEnabled();
    const key = todayLocal();
    const c = this.briefingCache.get(lang);
    // the same morning briefing for every admin for 30 minutes; a manual refresh at most once a minute
    if (c && c.key === key && Date.now() - c.at < (refresh ? 60_000 : 30 * 60_000)) return c.data;
    const facts = await this.briefingFacts();
    const system = `${BRIEFING_SYSTEM}\n${BRIEFING_LANGUAGE[lang]}`;
    const out = await this.run(() => this.engine.json({ system, prompt: facts, effort: 'medium' }, BriefingSchema));
    const data: Briefing = { headline: out.headline, items: out.items.slice(0, 5), generatedAt: new Date().toISOString() };
    this.briefingCache.set(lang, { key, at: Date.now(), data });
    return data;
  }
}
