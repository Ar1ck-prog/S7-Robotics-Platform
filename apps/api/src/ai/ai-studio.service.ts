import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { CONTRACT_PLACEHOLDERS, unknownPlaceholders } from '../finance/contract-pdf';
import { MaterialsService } from '../methodology/materials.service';
import { MethodologyLesson, type PlanStage } from '../methodology/methodology.entities';
import { SettingsService } from '../settings/settings.service';
import { Role } from '../users/user.entity';
import { AiService, firstName, type BriefingLang } from './ai.service';
import {
  ContractReviewSchema,
  ContractTemplateSchema,
  DigestSchema,
  LessonDraftSchema,
  OutlineSchema,
  SlidesSchema,
  type Digest,
  type LessonDraft,
  type Outline,
} from './ai.schemas';
import { renderSlidesPdf } from './slides-pdf';

const LANGUAGE: Record<BriefingLang, string> = {
  ru: 'Язык ответа: русский.',
  kk: 'Язык ответа: казахский (қазақ тілі, кириллица).',
  en: 'Язык ответа: английский.',
};

const METHODIST = `Ты опытный методист детского центра робототехники (LEGO WeDo, LEGO SPIKE, Arduino).
Пишешь для учителя, который ведёт урок с группой детей. Пиши по-русски, просто и конкретно: что делает учитель, что делают дети.
Каждый урок даёт одно новое умение, в нём есть сборка, программа, игра и часть «Сделай сам», где дети строят без инструкции.
Держи стиль и уровень сложности соседних уроков программы. Не выдумывай названия официальных наборов и моделей, которых нет в наборе;
если не уверен — опиши модель словами.`;

const SLIDES = `Ты делаешь презентацию к уроку робототехники для детей. Слайды показывают на экране во время урока.
Пиши крупно и коротко: заголовок до 6 слов, 2–5 пунктов по 3–8 слов. Без markdown и эмодзи.
Порядок как в плане урока: вопрос дня → что соберём → сборка → программа → игра → «Сделай сам» → итог.
Используй только содержание урока из запроса.`;

const LAWYER = `Ты помогаешь администратору детского центра робототехники в Казахстане (г. Актау) с договором на образовательные услуги.
Пиши по-русски, ясным юридическим языком, по законодательству Республики Казахстан. Ты не заменяешь юриста — в notes напомни, что проверить.
Персональные данные в шаблон не вписывай: вместо них используй только плейсхолдеры из списка в запросе, в виде {{ключ}}.`;

const REVIEWER = `Ты проверяешь шаблон договора детского центра робототехники (Казахстан) глазами осторожного юриста и родителя.
Найди неясные, рискованные или отсутствующие условия: оплата и просрочка, пропуски и перерасчёт, расторжение и возврат денег,
ответственность за ребёнка и имущество, персональные данные, фото и видео, срок действия. Не более 8 замечаний, важные первыми.
Плейсхолдеры вида {{ключ}} — это нормально, их подставляет система.`;

const DIGEST = `Ты пишешь родителям короткие итоги месяца о занятиях их ребёнка в центре робототехники.
Тепло и по делу, на «вы», без оценок и сравнений с другими детьми. Только факты из запроса: темы уроков, посещаемость, отзывы ментора.
Если пропусков много — скажи об этом бережно. Советы для дома — простые, без покупок.`;

/** Lessons whose topic is still the placeholder «Урок N» (and nothing else filled in) may be overwritten by AI. */
const isPlaceholder = (l: { number: number; topic: string; goals: string | null }) => (l.topic === `Урок ${l.number}` || !l.topic.trim()) && !l.goals;

/** Makes the plan add up to the lesson length (the model is close, the numbers must be exact). */
export function fitPlan(plan: PlanStage[], minutes: number): PlanStage[] {
  const clean = plan.filter((s) => s.title?.trim()).map((s) => ({ ...s, minutes: Math.max(1, Math.round(Number(s.minutes) || 1)) }));
  if (!clean.length) return [];
  const sum = clean.reduce((s, x) => s + x.minutes, 0);
  if (sum === minutes) return clean;
  const scaled = clean.map((s) => ({ ...s, minutes: Math.max(1, Math.round((s.minutes * minutes) / sum)) }));
  const diff = minutes - scaled.reduce((s, x) => s + x.minutes, 0);
  const longest = scaled.reduce((a, b, i) => (b.minutes > scaled[a].minutes ? i : a), 0);
  scaled[longest].minutes = Math.max(1, scaled[longest].minutes + diff);
  return scaled;
}

interface LessonRow {
  id: string;
  number: number;
  topic: string;
  goals: string | null;
  plan: PlanStage[];
  equipment: string | null;
  parentSummary: string | null;
  homework: string | null;
  programId: string;
  program: string;
  course: string | null;
  direction: string | null;
  level: string | null;
  ageFrom: number | null;
  ageTo: number | null;
}

/**
 * AI as a working tool, not a gadget: it drafts methodology (a lesson card, a whole program, slides),
 * contract templates and reviews, and monthly digests for parents. Nothing is saved without a person:
 * drafts come back to the form, applying is a separate, explicit step.
 */
@Injectable()
export class AiStudioService {
  private digestCache = new Map<string, { at: number; data: Digest & { generatedAt: string } }>();

  constructor(
    private readonly ai: AiService,
    private readonly ds: DataSource,
    private readonly settings: SettingsService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly materials: MaterialsService,
  ) {}

  // ---------- methodology ----------

  private async lessonRow(id: string): Promise<LessonRow> {
    const [row] = await this.ds.query(
      `SELECT ml.id, ml.number, ml.topic, ml.goals, ml.plan, ml.equipment, ml.parent_summary AS "parentSummary", ml.homework,
              p.id AS "programId", p.name AS program, c.name AS course, c.direction, c.level, c.age_from AS "ageFrom", c.age_to AS "ageTo"
         FROM methodology_lessons ml
         JOIN programs p ON p.id = ml.program_id AND p.deleted_at IS NULL
         LEFT JOIN courses c ON c.id = p.course_id
        WHERE ml.id = $1 AND ml.deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new NotFoundException('Урок методики не найден');
    return row;
  }

  /** Typical length of a lesson in this program (from the plans already written), 90 by default. */
  private async lessonMinutes(programId: string) {
    const rows: { total: number }[] = await this.ds.query(
      `SELECT (SELECT sum((x->>'minutes')::int) FROM jsonb_array_elements(plan) x)::int AS total
         FROM methodology_lessons WHERE program_id = $1 AND deleted_at IS NULL AND jsonb_array_length(plan) > 0`,
      [programId],
    );
    const totals = rows
      .map((r) => r.total)
      .filter((t) => t > 0)
      .sort((a, b) => a - b);
    return totals.length ? totals[Math.floor(totals.length / 2)] : 90;
  }

  private courseLine(l: Pick<LessonRow, 'program' | 'course' | 'direction' | 'level' | 'ageFrom' | 'ageTo'>) {
    const age = l.ageFrom || l.ageTo ? `, дети ${l.ageFrom ?? '?'}–${l.ageTo ?? '?'} лет` : '';
    return `Программа: ${l.program}${l.course ? ` (курс ${l.course}${l.direction ? `, ${l.direction}` : ''}${l.level ? `, уровень ${l.level}` : ''})` : ''}${age}`;
  }

  /** A full lesson card for the form: written from scratch or improved, in the style of its neighbours. */
  async lessonDraft(actor: Actor, lessonId: string, instructions?: string): Promise<Omit<LessonDraft, 'plan'> & { plan: PlanStage[]; minutes: number }> {
    const l = await this.lessonRow(lessonId);
    const minutes = await this.lessonMinutes(l.programId);
    const [{ total }] = await this.ds.query(`SELECT count(*)::int AS total FROM methodology_lessons WHERE program_id = $1 AND deleted_at IS NULL`, [
      l.programId,
    ]);
    const near: { number: number; topic: string }[] = await this.ds.query(
      `SELECT number, topic FROM methodology_lessons WHERE program_id = $1 AND deleted_at IS NULL AND number BETWEEN $2 - 3 AND $2 + 3 AND number <> $2 ORDER BY number`,
      [l.programId, l.number],
    );
    const [prev] = await this.ds.query(
      `SELECT number, topic, goals, plan FROM methodology_lessons
        WHERE program_id = $1 AND deleted_at IS NULL AND number < $2 AND goals IS NOT NULL ORDER BY number DESC LIMIT 1`,
      [l.programId, l.number],
    );
    const empty = isPlaceholder(l);
    const facts = [
      this.courseLine(l),
      `Номер урока: ${l.number} из ${total}`,
      `Длительность урока, мин: ${minutes}`,
      !empty && `Тема урока: ${l.topic}`,
      near.length && `Соседние уроки: ${near.map((n) => `${n.number}. ${n.topic}`).join('; ')}`,
      prev &&
        `Пример стиля — урок ${prev.number} «${prev.topic}»:\n${String(prev.goals).slice(0, 1200)}\nЭтапы: ${(prev.plan as PlanStage[]).map((s) => `${s.title} (${s.minutes})`).join(', ')}`,
      !empty &&
        `Текущая карточка урока (улучши её, сохранив суть):\nЦели: ${l.goals ?? '—'}\nПлан: ${l.plan.map((s) => `${s.title} (${s.minutes}) ${s.description ?? ''}`).join(' | ') || '—'}\nОборудование: ${l.equipment ?? '—'}\nДля родителей: ${l.parentSummary ?? '—'}\nДомой: ${l.homework ?? '—'}`,
      instructions?.trim() && `Пожелания: ${instructions.trim().slice(0, 2000)}`,
      `Задача: ${empty ? 'составь карточку урока с нуля' : 'улучши карточку урока'}.`,
    ].filter(Boolean);
    const out = await this.ai.structured({ system: METHODIST, prompt: facts.join('\n\n'), effort: 'medium', task: 'lesson' }, LessonDraftSchema);
    await this.audit.log(actor, 'ai.lesson_draft', 'methodology_lesson', lessonId, { mode: empty ? 'create' : 'improve' });
    return {
      topic: out.topic.trim().slice(0, 200) || l.topic,
      goals: out.goals.trim(),
      plan: fitPlan(out.plan, minutes),
      equipment: out.equipment.trim(),
      parentSummary: out.parentSummary.trim(),
      homework: out.homework.trim(),
      minutes,
    };
  }

  /** Topics and goals for a run of lessons (e.g. the whole SPIKE year). Shown for review, applied separately. */
  async programOutline(actor: Actor, programId: string, dto: { count: number; startNumber?: number; instructions?: string }): Promise<Outline> {
    const [p] = await this.ds.query(
      `SELECT p.id, p.name AS program, c.name AS course, c.direction, c.level, c.age_from AS "ageFrom", c.age_to AS "ageTo"
         FROM programs p LEFT JOIN courses c ON c.id = p.course_id WHERE p.id = $1 AND p.deleted_at IS NULL`,
      [programId],
    );
    if (!p) throw new NotFoundException('Программа не найдена');
    const lessons: { number: number; topic: string; goals: string | null }[] = await this.ds.query(
      `SELECT number, topic, goals FROM methodology_lessons WHERE program_id = $1 AND deleted_at IS NULL ORDER BY number`,
      [programId],
    );
    const filled = lessons.filter((l) => !isPlaceholder(l));
    const start = dto.startNumber ?? (filled.length ? Math.max(...filled.map((l) => l.number)) + 1 : 1);
    const facts = [
      this.courseLine(p),
      `Сколько уроков: ${dto.count}`,
      `Начать с урока: ${start}`,
      filled.length &&
        `Уже есть уроки: ${filled
          .map((l) => `${l.number}. ${l.topic}`)
          .join('; ')
          .slice(0, 4000)}`,
      dto.instructions?.trim() && `Пожелания: ${dto.instructions.trim().slice(0, 2000)}`,
      'Каждый 8-й урок — турнир или мини-проект по теме модуля. Сложность растёт плавно, умения не повторяются.',
    ].filter(Boolean);
    const out = await this.ai.structured({ system: METHODIST, prompt: facts.join('\n\n'), effort: 'medium', maxTokens: 16000, task: 'outline' }, OutlineSchema);
    await this.audit.log(actor, 'ai.program_outline', 'program', programId, { count: dto.count, start });
    // numbers are ours, not the model's: consecutive from `start`
    return {
      lessons: out.lessons.slice(0, dto.count).map((l, i) => ({ number: start + i, topic: l.topic.trim().slice(0, 200), goal: l.goal.trim() })),
    };
  }

  /** Writes the reviewed outline: creates missing lessons, fills placeholders; lessons written by hand stay unless overwrite. */
  async applyOutline(actor: Actor, programId: string, dto: { lessons: { number: number; topic: string; goal: string }[]; overwrite?: boolean }) {
    const [p] = await this.ds.query(`SELECT id FROM programs WHERE id = $1 AND deleted_at IS NULL`, [programId]);
    if (!p) throw new NotFoundException('Программа не найдена');
    let created = 0;
    let updated = 0;
    let kept = 0;
    await this.ds.transaction(async (m) => {
      const repo = m.getRepository(MethodologyLesson);
      for (const l of dto.lessons) {
        const existing = await repo.findOne({ where: { programId, number: l.number } });
        const data = { topic: l.topic.trim().slice(0, 200), goals: `Цель: ${l.goal.trim()}` };
        if (!existing) {
          await repo.save(repo.create({ programId, number: l.number, ...data }));
          created++;
        } else if (dto.overwrite || isPlaceholder(existing)) {
          await repo.update(existing.id, data);
          updated++;
        } else kept++;
      }
      await this.audit.log(actor, 'ai.program_outline.apply', 'program', programId, { created, updated, kept }, m);
    });
    return { created, updated, kept };
  }

  /** A slide deck from the lesson card, rendered to PDF and added to the lesson's materials (watermarked like any other). */
  async lessonSlides(actor: Actor, lessonId: string, instructions?: string) {
    const l = await this.lessonRow(lessonId);
    if (isPlaceholder(l)) throw new BadRequestException('Сначала заполните тему и план урока — презентация строится по ним');
    const facts = [
      this.courseLine(l),
      `Номер урока: ${l.number}`,
      `Тема урока: ${l.topic}`,
      l.goals && `Цели:\n${l.goals.slice(0, 3000)}`,
      l.plan.length &&
        `План урока:\n${l.plan.map((s) => `- ${s.title} (${s.minutes} мин)${s.description ? `: ${s.description.slice(0, 400)}` : ''}`).join('\n')}`,
      l.parentSummary && `Итог для родителей: ${l.parentSummary}`,
      instructions?.trim() && `Пожелания: ${instructions.trim().slice(0, 1000)}`,
    ].filter(Boolean);
    const deck = await this.ai.structured({ system: SLIDES, prompt: facts.join('\n\n'), effort: 'medium', task: 'slides' }, SlidesSchema);
    if (!deck.slides.length) throw new BadRequestException('ИИ не предложил ни одного слайда — попробуйте ещё раз');
    const centerName = (await this.settings.get('center.name')) || 'S7 Robotics';
    const pdf = await renderSlidesPdf(deck, { centerName, course: l.course ?? l.program, lessonNumber: l.number });
    const path = join(tmpdir(), `s7-slides-${randomUUID()}.pdf`);
    await writeFile(path, pdf);
    // MaterialsService.upload removes the temp file and queues the protected-page conversion
    return this.materials.upload(
      lessonId,
      // multer hands names over as latin1 bytes and upload() decodes them back to UTF-8 — do the same here
      { originalname: Buffer.from(`Урок ${l.number} — презентация ИИ.pdf`, 'utf8').toString('latin1'), mimetype: 'application/pdf', path, size: pdf.length },
      actor,
      { title: `Презентация ИИ · ${l.topic}`.slice(0, 255) },
    );
  }

  // ---------- contracts ----------

  async contractTemplate(actor: Actor, dto: { instructions: string; baseBody?: string }) {
    const [centerName, req, dueDay] = await Promise.all([
      this.settings.get('center.name'),
      this.settings.get('center.requisites'),
      this.settings.get('payments.defaultDueDay'),
    ]);
    const facts = [
      `Центр: ${centerName}${req.address ? `, ${req.address}` : ''}`,
      `Срок оплаты по умолчанию: до ${dueDay} числа месяца`,
      `Доступные плейсхолдеры (только они!): ${CONTRACT_PLACEHOLDERS.map((k) => `{{${k}}}`).join(', ')}`,
      dto.baseBody?.trim() && `Текущий шаблон (возьми за основу):\n${dto.baseBody.trim().slice(0, 12000)}`,
      `Что нужно: ${dto.instructions.trim().slice(0, 3000)}`,
    ].filter(Boolean);
    const out = await this.ai.structured(
      { system: LAWYER, prompt: facts.join('\n\n'), effort: 'high', maxTokens: 16000, task: 'contract' },
      ContractTemplateSchema,
    );
    await this.audit.log(actor, 'ai.contract_template', 'contract_template', null, { instructions: dto.instructions.slice(0, 300) });
    return { name: out.name.trim().slice(0, 120), body: out.body.trim(), notes: out.notes, unknownPlaceholders: unknownPlaceholders(out.body) };
  }

  async contractReview(actor: Actor, body: string) {
    const out = await this.ai.structured(
      { system: REVIEWER, prompt: `Шаблон договора:\n${body.trim().slice(0, 20000)}`, effort: 'high', task: 'review' },
      ContractReviewSchema,
    );
    await this.audit.log(actor, 'ai.contract_review', 'contract_template', null, { issues: out.issues.length });
    return { ...out, issues: out.issues.slice(0, 8), unknownPlaceholders: unknownPlaceholders(body) };
  }

  // ---------- parents ----------

  /** Monthly digest about one child for their parent. Only the first name and lesson facts go to the model. */
  async parentDigest(actor: Actor, studentId: string, month: string, lang: BriefingLang = 'ru') {
    if (actor.role !== Role.PARENT || !(await this.access.parentStudentIds(actor.id)).includes(studentId))
      throw new ForbiddenException('Нет доступа к ребёнку');
    const key = `${studentId}:${month}:${lang}`;
    const cached = this.digestCache.get(key);
    if (cached && Date.now() - cached.at < 6 * 3600_000) return { empty: false, ...cached.data };

    const from = `${month}-01`;
    const [student] = await this.ds.query(`SELECT full_name AS "fullName" FROM students WHERE id = $1 AND deleted_at IS NULL`, [studentId]);
    if (!student) throw new NotFoundException('Ребёнок не найден');
    const lessons: { day: string; topic: string | null; status: string | null; general: string | null; personal: string | null; course: string }[] =
      await this.ds.query(
        `SELECT to_char(l.starts_at AT TIME ZONE 'Asia/Almaty', 'DD.MM') AS day, ml.topic, a.status, c.name AS course,
                CASE WHEN l.feedback_sent_at IS NOT NULL THEN gf.text END AS general,
                CASE WHEN l.feedback_sent_at IS NOT NULL THEN pf.text END AS personal
           FROM group_enrollments e
           JOIN groups g ON g.id = e.group_id
           JOIN courses c ON c.id = g.course_id
           JOIN lessons l ON l.group_id = g.id AND l.deleted_at IS NULL AND l.status = 'done'
           LEFT JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = l.program_number AND ml.deleted_at IS NULL
           LEFT JOIN attendance a ON a.lesson_id = l.id AND a.student_id = e.student_id
           LEFT JOIN lesson_feedback gf ON gf.lesson_id = l.id AND gf.student_id IS NULL
           LEFT JOIN lesson_feedback pf ON pf.lesson_id = l.id AND pf.student_id = e.student_id
          WHERE e.student_id = $1 AND e.deleted_at IS NULL
            AND (l.starts_at AT TIME ZONE 'Asia/Almaty')::date >= $2::date
            AND (l.starts_at AT TIME ZONE 'Asia/Almaty')::date < ($2::date + interval '1 month')
            AND (l.starts_at AT TIME ZONE 'Asia/Almaty')::date >= e.start_date
            AND (e.end_date IS NULL OR (l.starts_at AT TIME ZONE 'Asia/Almaty')::date <= e.end_date)
          ORDER BY l.starts_at`,
        [studentId, from],
      );
    if (!lessons.length) return { empty: true as const };
    const name = firstName(student.fullName);
    const present = lessons.filter((l) => l.status === 'present' || l.status === 'late').length;
    const missed = lessons.filter((l) => l.status === 'absent' || l.status === 'excused').length;
    const att: Record<string, string> = { present: 'был', late: 'опоздал', absent: 'пропустил', excused: 'пропустил по уважительной' };
    const facts = [
      `Ребёнок: ${name}`,
      `Курс: ${[...new Set(lessons.map((l) => l.course))].join(', ')}`,
      `Месяц: ${month}. Занятий прошло: ${lessons.length}, был на ${present}, пропустил ${missed}.`,
      `Темы месяца: ${[...new Set(lessons.map((l) => l.topic).filter(Boolean))].join('; ') || 'не указаны'}`,
      `Занятия:\n${lessons
        .map(
          (l) =>
            `- ${l.day}${l.topic ? ` «${l.topic}»` : ''}${l.status ? `, ${att[l.status] ?? l.status}` : ''}${l.general ? `. Отчёт ментора: ${l.general.slice(0, 600)}` : ''}${l.personal ? `. Лично о ребёнке: ${l.personal.slice(0, 600)}` : ''}`,
        )
        .join('\n')}`,
    ].join('\n');
    const out = await this.ai.structured({ system: `${DIGEST}\n${LANGUAGE[lang]}`, prompt: facts, effort: 'low', task: 'digest' }, DigestSchema);
    const data = {
      summary: out.summary.trim(),
      highlights: out.highlights.slice(0, 4),
      tips: out.tips.slice(0, 3),
      stats: { lessons: lessons.length, present, missed },
      generatedAt: new Date().toISOString(),
    };
    this.digestCache.set(key, { at: Date.now(), data });
    return { empty: false as const, ...data };
  }
}
