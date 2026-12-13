import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AnalyticsService } from '../analytics/analytics.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { addDays, localDate, localTime, todayLocal } from '../common/time';
import { InventoryService } from '../inventory/inventory.service';
import { MoneyWatchService } from '../money-watch/money-watch.service';
import { moneyFacts } from './ai-money.service';
import type { AgentTool, AgentTurn } from './ai.engine';
import { AiService, firstName, type BriefingLang } from './ai.service';
import { tenge } from '../common/money-format';

const WEEKDAY = ['', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

const LANGUAGE: Record<BriefingLang, string> = {
  ru: 'Отвечай по-русски.',
  kk: 'Отвечай по-казахски (қазақ тілі, кириллица).',
  en: 'Answer in English.',
};

const SYSTEM = `Ты ИИ-ассистент администратора детского центра робототехники S7 Robotics (Актау).
У тебя есть инструменты, которые читают живые данные центра: ученики, группы, расписание, долги, заявки, деньги и куда они уходят, методика, инвентарь.
Правила:
- Отвечай только по данным из инструментов. Если данных нет — так и скажи и подскажи, где их завести. Цифры не выдумывай.
- Сначала вызови нужные инструменты (можно несколько), потом ответь коротко и по делу: вывод первым, затем детали списком.
- Людей называй только по имени, как в данных инструментов. Телефоны и фамилии у тебя не бывает — не проси их.
- Ты только читаешь данные. Если нужно что-то изменить, скажи, в каком разделе это сделать, и дай ссылку.
- Формат: обычный текст, можно **жирный**, списки «- » и ссылки вида [текст](/admin/...) только на пути из данных инструментов. Без таблиц и заголовков.`;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * The assistant: a conversation with Claude that may call read-only tools over the centre's data.
 * The conversation lives in the browser; every request carries it (max 20 turns) and nothing is stored here.
 * Privacy: tools return first names, counts and sums — never surnames, phones or birth dates.
 */
@Injectable()
export class AiAssistantService {
  constructor(
    private readonly ai: AiService,
    private readonly ds: DataSource,
    private readonly analytics: AnalyticsService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly money: MoneyWatchService,
  ) {}

  tools(actor: Actor): AgentTool[] {
    const tool = <S extends z.ZodObject>(name: string, description: string, input: S, run: (i: z.infer<S>) => Promise<string>): AgentTool =>
      ({ name, description, input, run }) as unknown as AgentTool;
    return [
      tool('center_snapshot', 'Сводка центра на сегодня: ученики, посещаемость, деньги месяца, долги, заявки, группы, инвентарь.', z.object({}), () =>
        this.ai.briefingFacts(),
      ),
      tool(
        'find_students',
        'Найти учеников по части имени или фамилии. Возвращает имя, статус, группы, посещаемость за 30 дней и ссылку на карточку.',
        z.object({ query: z.string().describe('Часть имени, 2+ буквы') }),
        (i) => this.findStudents(i.query),
      ),
      tool('groups', 'Все группы: курс, филиал, ментор, заполненность, расписание, программа и пройденный урок.', z.object({}), () => this.groups()),
      tool(
        'schedule',
        'Занятия за период (по умолчанию сегодня и завтра): дата, время, группа, ментор, статус, урок программы.',
        z.object({ from: date.optional().describe('YYYY-MM-DD'), to: date.optional().describe('YYYY-MM-DD, включительно, не больше 14 дней от from') }),
        (i) => this.schedule(i.from, i.to),
      ),
      tool('debts', 'Семьи с просроченной оплатой и счета, которые надо оплатить в ближайшие 7 дней.', z.object({}), () => this.debts()),
      tool('leads', 'Воронка заявок: сколько в каждом статусе и кто ждёт ответа дольше суток.', z.object({}), () => this.leads()),
      tool(
        'finance_month',
        'Деньги за месяц: начислено, оплачено, долг, зарплаты, расходы, прибыль, плюс динамика за полгода.',
        z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM, по умолчанию текущий') }),
        (i) => this.finance(i.month),
      ),
      tool(
        'money_watch',
        'Куда уходят деньги за месяц: статьи расходов и зарплаты против обычного уровня, и находки проверки (двойные записи, переплаты, счета не выставлены, резкий рост статьи, крупные скидки и расходы без комментария).',
        z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM, по умолчанию текущий') }),
        async (i) => `${moneyFacts(await this.money.overview(`${i.month ?? todayLocal().slice(0, 7)}-01`))}\nПодробно и с кнопками: [Куда уходят деньги](/admin/money)`,
      ),
      tool(
        'methodology_lesson',
        'Карточка урока методики: тема, цели, план по минутам. Без program — первая программа, где есть урок с этим номером.',
        z.object({ number: z.number().int().describe('Номер урока'), program: z.string().optional().describe('Часть названия программы, напр. WeDo') }),
        (i) => this.methodologyLesson(i.number, i.program),
      ),
      tool(
        'inventory',
        'Инвентарь: сколько всего, что в ремонте, что заканчивается, хватает ли наборов на группы, открытые сообщения о поломках.',
        z.object({}),
        () => this.inventoryReport(actor),
      ),
    ];
  }

  async chat(actor: Actor, messages: AgentTurn[], lang: BriefingLang = 'ru') {
    const history = messages.slice(-20).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    const today = todayLocal();
    const system = `${SYSTEM}\nСегодня ${today} (${WEEKDAY[new Date(`${today}T12:00:00Z`).getUTCDay() || 7]}), часовой пояс Актау.\n${LANGUAGE[lang]}`;
    const res = await this.ai.converse({ system, messages: history, tools: this.tools(actor), effort: 'medium' });
    await this.audit.log(actor, 'ai.assistant', 'ai', null, { tools: res.toolsUsed, question: history.at(-1)?.content.slice(0, 200) });
    return res;
  }

  // ---------- tools ----------

  private async findStudents(query: string) {
    const q = query.trim();
    if (q.length < 2) return 'Нужно хотя бы 2 буквы имени.';
    const rows: { id: string; fullName: string; status: string; groups: string | null; present: number; marked: number }[] = await this.ds.query(
      `SELECT s.id, s.full_name AS "fullName", s.status,
              (SELECT string_agg(g.name, ', ') FROM group_enrollments e JOIN groups g ON g.id = e.group_id
                WHERE e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL) AS groups,
              (SELECT count(*) FILTER (WHERE a.status IN ('present', 'late'))::int FROM attendance a JOIN lessons l ON l.id = a.lesson_id
                WHERE a.student_id = s.id AND l.starts_at > now() - interval '30 days') AS present,
              (SELECT count(*)::int FROM attendance a JOIN lessons l ON l.id = a.lesson_id
                WHERE a.student_id = s.id AND l.starts_at > now() - interval '30 days') AS marked
         FROM students s WHERE s.deleted_at IS NULL AND s.full_name ILIKE $1 ORDER BY s.full_name LIMIT 10`,
      [`%${q}%`],
    );
    if (!rows.length) return `Учеников по запросу «${q}» нет.`;
    return rows
      .map(
        (r) =>
          `- ${firstName(r.fullName)} (${r.status === 'active' ? 'занимается' : r.status}) — группы: ${r.groups ?? 'нет'}; посещаемость за 30 дней: ${r.marked ? `${r.present} из ${r.marked}` : 'нет отметок'}; карточка: /admin/students/${r.id}`,
      )
      .join('\n');
  }

  private async groups() {
    const rows: {
      id: string;
      name: string;
      course: string;
      branch: string;
      mentor: string | null;
      students: number;
      capacity: number;
      schedule: { weekday: number; startTime: string; durationMin: number }[];
      status: string;
      program: string | null;
      lastNumber: number | null;
    }[] = await this.ds.query(
      `SELECT g.id, g.name, c.name AS course, b.name AS branch, u.full_name AS mentor, g.capacity, g.schedule, g.status, p.name AS program,
              (SELECT count(*)::int FROM group_enrollments e JOIN students st ON st.id = e.student_id
                WHERE e.group_id = g.id AND e.end_date IS NULL AND e.deleted_at IS NULL AND st.status = 'active') AS students,
              (SELECT max(l.program_number) FROM lessons l WHERE l.group_id = g.id AND l.status = 'done' AND l.deleted_at IS NULL) AS "lastNumber"
         FROM groups g JOIN courses c ON c.id = g.course_id JOIN branches b ON b.id = g.branch_id
         LEFT JOIN users u ON u.id = g.mentor_id LEFT JOIN programs p ON p.id = g.program_id
        WHERE g.deleted_at IS NULL AND g.status <> 'archived' ORDER BY g.name`,
    );
    if (!rows.length) return 'Групп пока нет.';
    return rows
      .map((g) => {
        const sch = g.schedule?.length ? g.schedule.map((s) => `${WEEKDAY[s.weekday]} ${s.startTime}`).join(', ') : 'расписание не задано';
        return `- ${g.name} (${g.course}, ${g.branch}) — ментор ${g.mentor ? firstName(g.mentor) : 'не назначен'}; ${g.students}/${g.capacity} детей; ${sch}; программа ${g.program ?? 'не выбрана'}${g.lastNumber ? `, пройден урок ${g.lastNumber}` : ''}; статус ${g.status}; /admin/groups/${g.id}`;
      })
      .join('\n');
  }

  private async schedule(from?: string, to?: string) {
    const start = from ?? todayLocal();
    let end = to ?? addDays(start, 1);
    if (end < start) end = start;
    if (addDays(start, 14) < end) end = addDays(start, 14);
    const rows: { id: string; startsAt: Date; group: string; mentor: string | null; status: string; number: number | null; topic: string | null }[] =
      await this.ds.query(
        `SELECT l.id, l.starts_at AS "startsAt", g.name AS "group", u.full_name AS mentor, l.status, l.program_number AS number, ml.topic
           FROM lessons l JOIN groups g ON g.id = l.group_id
           LEFT JOIN users u ON u.id = coalesce(l.mentor_id, g.mentor_id)
           LEFT JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = l.program_number AND ml.deleted_at IS NULL
          WHERE l.deleted_at IS NULL AND (l.starts_at AT TIME ZONE 'Asia/Almaty')::date BETWEEN $1 AND $2
          ORDER BY l.starts_at LIMIT 80`,
        [start, end],
      );
    if (!rows.length) return `Занятий с ${start} по ${end} нет${start === todayLocal() ? ' (возможно, у групп не задано расписание)' : ''}.`;
    return rows
      .map(
        (l) =>
          `- ${localDate(l.startsAt)} ${localTime(l.startsAt)} — ${l.group}, ментор ${l.mentor ? firstName(l.mentor) : '—'}, ${l.status}${l.number ? `, урок ${l.number}${l.topic ? ` «${l.topic}»` : ''}` : ''}; /admin/lessons/${l.id}`,
      )
      .join('\n');
  }

  private async debts() {
    const a = await this.analytics.attention();
    const lines = [
      a.debtors.length
        ? `Просрочка (${a.debtors.length} семей):\n${a.debtors
            .map(
              (d: { parentId: string; parentName: string; children: string; debt: number; since: string }) =>
                `- ${firstName(d.parentName)} (дети: ${d.children.split(', ').map(firstName).join(', ')}) — ${tenge(d.debt)}, с ${d.since}; /admin/families/${d.parentId}`,
            )
            .join('\n')}`
        : 'Просроченных оплат нет.',
      a.dueSoon.length
        ? `К оплате в ближайшие 7 дней:\n${a.dueSoon
            .map((d: { studentName: string; left: number; dueDate: string }) => `- ${firstName(d.studentName)} — ${tenge(d.left)} до ${d.dueDate}`)
            .join('\n')}`
        : 'Счетов к оплате на неделе нет.',
    ];
    return lines.join('\n\n');
  }

  private async leads() {
    const counts: { status: string; n: number }[] = await this.ds.query(
      `SELECT status, count(*)::int AS n FROM leads WHERE deleted_at IS NULL GROUP BY status ORDER BY status`,
    );
    const stale: { name: string; childAge: number | null; course: string | null; days: number }[] = await this.ds.query(
      `SELECT l.name, l.child_age AS "childAge", c.name AS course, floor(extract(epoch FROM now() - l.created_at) / 86400)::int AS days
         FROM leads l LEFT JOIN courses c ON c.id = l.course_id
        WHERE l.deleted_at IS NULL AND l.status = 'new' AND l.created_at < now() - interval '1 day' ORDER BY l.created_at LIMIT 15`,
    );
    if (!counts.length) return 'Заявок пока нет.';
    return [
      `По статусам: ${counts.map((c) => `${c.status} — ${c.n}`).join(', ')}. Раздел: /admin/leads`,
      stale.length
        ? `Ждут ответа больше суток:\n${stale.map((s) => `- ${firstName(s.name)}${s.childAge ? `, ребёнку ${s.childAge}` : ''}${s.course ? `, ${s.course}` : ''} — ${s.days} дн.`).join('\n')}`
        : 'Все новые заявки обработаны в течение суток.',
    ].join('\n');
  }

  private async finance(month?: string) {
    const period = `${month ?? todayLocal().slice(0, 7)}-01`;
    const d = await this.analytics.dashboard({ period });
    const m = d.money;
    return [
      `Месяц ${period.slice(0, 7)}: начислено ${tenge(m.billed)}, оплачено ${tenge(m.paid)}, долг ${tenge(m.debt)} (просрочено ${tenge(m.overdue)}), зарплаты ${tenge(m.payroll)}, расходы ${tenge(m.expenses)}, прибыль ${tenge(m.profit)}.`,
      `Динамика: ${d.trend.map((t: { period: string; billed: number; profit: number }) => `${t.period.slice(0, 7)} начислено ${tenge(t.billed)}, прибыль ${tenge(t.profit)}`).join('; ')}.`,
      `Ученики: ${d.people.students}, групп ${d.people.groups}. Подробно: /admin/finance, /admin/reports`,
    ].join('\n');
  }

  private async methodologyLesson(number: number, program?: string) {
    const [l] = await this.ds.query(
      `SELECT ml.id, ml.topic, ml.goals, ml.plan, ml.equipment, p.name AS program
         FROM methodology_lessons ml JOIN programs p ON p.id = ml.program_id AND p.deleted_at IS NULL
        WHERE ml.deleted_at IS NULL AND ml.number = $1 AND ($2::text IS NULL OR p.name ILIKE '%' || $2 || '%')
        ORDER BY p.name LIMIT 1`,
      [number, program ?? null],
    );
    if (!l) return `Урока ${number}${program ? ` в программе «${program}»` : ''} нет.`;
    const plan = (l.plan as { title: string; minutes: number }[]).map((s) => `${s.title} (${s.minutes} мин)`).join(', ');
    return `${l.program}, урок ${number} «${l.topic}»\n${(l.goals ?? 'Цели не заполнены').slice(0, 1500)}\nПлан: ${plan || 'не заполнен'}\nПодготовить: ${l.equipment ?? '—'}\nКарточка: /admin/methodology/lessons/${l.id}`;
  }

  private async inventoryReport(actor: Actor) {
    const s = await this.inventory.summary();
    if (!s.lines) return 'Инвентарь пока не заведён. Раздел: /admin/inventory';
    const items = (await this.inventory.list(actor, {})) as {
      name: string;
      code: string | null;
      condition: string;
      low: boolean;
      quantity: number;
      minQuantity: number | null;
      branchName: string | null;
    }[];
    const broken = items.filter((i) => i.condition === 'repair' || i.condition === 'broken');
    const low = items.filter((i) => i.low);
    const reports = (await this.inventory.reports(true)) as { itemName: string; comment: string; userName: string | null }[];
    return [
      `Позиций ${s.lines}, единиц ${s.units}, рабочих наборов ${s.kitsOk}, в ремонте ${s.needRepair}, заканчивается ${s.low}, стоимость на учёте ${tenge(s.value)}.`,
      `Наборы по филиалам (1 набор на пару детей): ${s.coverage
        .map((c: { branch: string; kitsOk: number; kitsNeeded: number }) => `${c.branch}: ${c.kitsOk} из нужных ${c.kitsNeeded}${c.kitsOk < c.kitsNeeded ? ' — не хватает' : ''}`)
        .join('; ')}.`,
      broken.length && `В ремонте/сломано: ${broken.map((i) => `${i.name}${i.code ? ` ${i.code}` : ''} (${i.branchName ?? 'без филиала'})`).join('; ')}.`,
      low.length && `Заканчивается: ${low.map((i) => `${i.name} — ${i.quantity} шт. (минимум ${i.minQuantity})`).join('; ')}.`,
      reports.length && `Сообщения менторов: ${reports.map((r) => `${r.itemName}: «${r.comment}» (${r.userName ? firstName(r.userName) : '—'})`).join('; ')}.`,
      'Раздел: /admin/inventory',
    ]
      .filter(Boolean)
      .join('\n');
  }
}
