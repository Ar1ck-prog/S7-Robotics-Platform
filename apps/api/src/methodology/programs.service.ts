import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Group } from '../center/center.entities';
import { LessonsService } from '../center/lessons.service';
import { Actor } from '../common/actor';
import { AssignProgramDto, ImportQuizzesDto, MethodologyLessonDto, ProgramDto, SkillDto, UpdateProgramDto } from './methodology.dto';
import { Material, MaterialStatus, MethodologyLesson, Program, QuizQuestion, Skill } from './methodology.entities';
import { WEDO_QUIZZES } from './wedo-quizzes';

@Injectable()
export class ProgramsService {
  constructor(
    private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly lessons: LessonsService,
  ) {}

  private get programs() {
    return this.ds.getRepository(Program);
  }
  private get mlessons() {
    return this.ds.getRepository(MethodologyLesson);
  }

  /** Programs with lesson counts, material readiness and groups following each program. */
  async list() {
    const programs = await this.programs.find({ relations: { course: true }, order: { name: 'ASC' } });
    if (!programs.length) return [];
    const stats: { program_id: string; lessons: number; filled: number; materials: number; ready: number; failed: number }[] = await this.ds.query(
      `SELECT ml.program_id,
              count(DISTINCT ml.id)::int AS lessons,
              count(DISTINCT ml.id) FILTER (WHERE m.id IS NOT NULL)::int AS filled,
              count(m.id)::int AS materials,
              count(m.id) FILTER (WHERE m.status = 'ready')::int AS ready,
              count(m.id) FILTER (WHERE m.status = 'failed')::int AS failed
         FROM methodology_lessons ml
         LEFT JOIN materials m ON m.lesson_id = ml.id AND m.deleted_at IS NULL AND m.is_current
        WHERE ml.deleted_at IS NULL
        GROUP BY ml.program_id`,
    );
    const groups: { id: string; name: string; program_id: string }[] = await this.ds.query(
      `SELECT id, name, program_id FROM groups WHERE program_id IS NOT NULL AND deleted_at IS NULL AND status <> 'archived' ORDER BY name`,
    );
    return programs.map((p) => {
      const s = stats.find((x) => x.program_id === p.id);
      return {
        ...p,
        lessonsCount: s?.lessons ?? 0,
        lessonsWithMaterials: s?.filled ?? 0,
        materialsCount: s?.materials ?? 0,
        materialsReady: s?.ready ?? 0,
        materialsFailed: s?.failed ?? 0,
        groups: groups.filter((g) => g.program_id === p.id).map((g) => ({ id: g.id, name: g.name })),
      };
    });
  }

  async get(id: string) {
    const program = await this.programs.findOne({ where: { id }, relations: { course: true } });
    if (!program) throw new NotFoundException('Программа не найдена');
    const lessons = await this.mlessons.find({ where: { programId: id }, order: { number: 'ASC' } });
    const materials = lessons.length
      ? await this.ds.getRepository(Material).find({
          where: { lessonId: In(lessons.map((l) => l.id)), isCurrent: true },
          select: { id: true, lessonId: true, title: true, kind: true, status: true, pages: true, version: true, originalName: true, size: true },
          order: { sortOrder: 'ASC', createdAt: 'ASC' },
        })
      : [];
    const groups = await this.ds.query(
      `SELECT g.id, g.name, g.program_start_number AS "programStartNumber",
              (SELECT max(program_number) FROM lessons l WHERE l.group_id = g.id AND l.status = 'done' AND l.deleted_at IS NULL) AS "lastDone",
              (SELECT min(program_number) FROM lessons l WHERE l.group_id = g.id AND l.status = 'planned' AND l.starts_at > now() AND l.deleted_at IS NULL) AS "nextNumber"
         FROM groups g WHERE g.program_id = $1 AND g.deleted_at IS NULL ORDER BY g.name`,
      [id],
    );
    return {
      ...program,
      groups,
      lessons: lessons.map((l) => ({ ...l, materials: materials.filter((m) => m.lessonId === l.id) })),
    };
  }

  async create(dto: ProgramDto, actor: Actor) {
    const { lessonsCount, ...rest } = dto;
    const program = await this.ds.transaction(async (m) => {
      const p = await m.save(Program, m.create(Program, { ...rest, courseId: rest.courseId ?? null, description: rest.description ?? null }));
      if (lessonsCount)
        await m.insert(
          MethodologyLesson,
          Array.from({ length: lessonsCount }, (_, i) => ({ programId: p.id, number: i + 1, topic: `Урок ${i + 1}` })),
        );
      return p;
    });
    await this.audit.log(actor, 'program.create', 'program', program.id, dto);
    return this.get(program.id);
  }

  async update(id: string, dto: UpdateProgramDto, actor: Actor) {
    await this.get(id);
    const { lessonsCount, ...rest } = dto;
    await this.programs.update(id, rest);
    if (lessonsCount) await this.ensureLessons(id, lessonsCount);
    await this.audit.log(actor, 'program.update', 'program', id, dto);
    return this.get(id);
  }

  async remove(id: string, actor: Actor) {
    const used = await this.ds.getRepository(Group).count({ where: { programId: id } });
    if (used) throw new ConflictException('Программу используют группы — сначала назначьте им другую');
    await this.programs.softDelete(id);
    await this.audit.log(actor, 'program.delete', 'program', id);
    return { ok: true };
  }

  /** Creates missing lessons up to `count` (never deletes). */
  async ensureLessons(programId: string, count: number) {
    const existing = await this.mlessons.find({ where: { programId }, select: { number: true } });
    const have = new Set(existing.map((l) => l.number));
    const rows = [];
    for (let n = 1; n <= count; n++) if (!have.has(n)) rows.push({ programId, number: n, topic: `Урок ${n}` });
    if (rows.length) await this.mlessons.insert(rows);
    return rows.length;
  }

  async lessonByNumber(programId: string, number: number, create = false) {
    let l = await this.mlessons.findOne({ where: { programId, number } });
    if (!l && create) l = await this.mlessons.save(this.mlessons.create({ programId, number, topic: `Урок ${number}` }));
    return l;
  }

  async getLesson(id: string) {
    const l = await this.mlessons.findOne({ where: { id }, relations: { program: true } });
    if (!l) throw new NotFoundException('Урок методики не найден');
    const materials = await this.ds.getRepository(Material).find({ where: { lessonId: id }, order: { sortOrder: 'ASC', createdAt: 'ASC' } });
    const skills = l.skillIds.length ? await this.ds.getRepository(Skill).find({ where: { id: In(l.skillIds) } }) : [];
    const [prev, next] = await Promise.all([
      this.mlessons.findOne({ where: { programId: l.programId, number: l.number - 1 }, select: { id: true, number: true, topic: true } }),
      this.mlessons.findOne({ where: { programId: l.programId, number: l.number + 1 }, select: { id: true, number: true, topic: true } }),
    ]);
    return {
      ...l,
      skills,
      materials: materials.filter((m) => m.isCurrent).map(publicMaterial),
      history: materials.filter((m) => !m.isCurrent).map(publicMaterial),
      prev,
      next,
    };
  }

  async createLesson(programId: string, dto: MethodologyLessonDto, actor: Actor) {
    await this.get(programId);
    let number = dto.number;
    if (!number) {
      const [{ max }] = await this.ds.query(
        `SELECT coalesce(max(number), 0)::int AS max FROM methodology_lessons WHERE program_id = $1 AND deleted_at IS NULL`,
        [programId],
      );
      number = max + 1;
    }
    if (await this.mlessons.findOne({ where: { programId, number } })) throw new ConflictException(`Урок №${number} уже есть`);
    const l = await this.mlessons.save(this.mlessons.create({ ...dto, programId, number, topic: dto.topic ?? `Урок ${number}` }));
    await this.audit.log(actor, 'methodology.lesson.create', 'methodology_lesson', l.id, dto);
    return this.getLesson(l.id);
  }

  async updateLesson(id: string, dto: MethodologyLessonDto, actor: Actor) {
    const l = await this.mlessons.findOne({ where: { id } });
    if (!l) throw new NotFoundException('Урок методики не найден');
    if (dto.number && dto.number !== l.number && (await this.mlessons.findOne({ where: { programId: l.programId, number: dto.number } })))
      throw new ConflictException(`Урок №${dto.number} уже есть`);
    if (dto.plan && dto.plan.reduce((s, p) => s + p.minutes, 0) > 600) throw new BadRequestException('План урока длиннее 10 часов');
    if (dto.quiz?.some((q) => q.correct >= q.options.length)) throw new BadRequestException('В квизе отмечен несуществующий ответ');
    await this.mlessons.update(id, dto);
    await this.audit.log(actor, 'methodology.lesson.update', 'methodology_lesson', id, { fields: Object.keys(dto) });
    return this.getLesson(id);
  }

  /**
   * Fills lesson quizzes of a program from the built-in WeDo set by lesson number.
   * Tournament lessons without their own quiz get a mixed quiz from the previous seven lessons.
   * Lessons that already have a quiz are kept unless `overwrite` is set.
   */
  async importWedoQuizzes(programId: string, dto: ImportQuizzesDto, actor: Actor) {
    await this.get(programId);
    const lessons = await this.mlessons.find({ where: { programId }, order: { number: 'ASC' } });
    let filled = 0;
    let skipped = 0;
    for (const l of lessons) {
      const quiz = wedoQuizFor(l.number);
      if (!quiz.length) continue;
      if (l.quiz?.length && !dto.overwrite) {
        skipped++;
        continue;
      }
      await this.mlessons.update(l.id, { quiz });
      filled++;
    }
    await this.audit.log(actor, 'methodology.quiz.import', 'program', programId, { filled, skipped, overwrite: !!dto.overwrite });
    return { filled, skipped, total: lessons.length };
  }

  async removeLesson(id: string, actor: Actor) {
    await this.mlessons.softDelete(id);
    await this.audit.log(actor, 'methodology.lesson.delete', 'methodology_lesson', id);
    return { ok: true };
  }

  /** Admin picks groups and a program: each held lesson of the group gets the next program lesson. */
  async assign(programId: string, dto: AssignProgramDto, actor: Actor) {
    await this.get(programId);
    await this.ds.transaction(async (m) => {
      for (const gid of dto.groupIds) {
        await m.update(Group, gid, { programId, ...(dto.startNumber ? { programStartNumber: dto.startNumber } : {}) });
        await this.lessons.renumber(gid, m);
      }
    });
    await this.audit.log(actor, 'program.assign', 'program', programId, dto);
    return this.get(programId);
  }

  skills() {
    return this.ds.getRepository(Skill).find({ order: { direction: 'ASC', name: 'ASC' } });
  }
  async createSkill(dto: SkillDto, actor: Actor) {
    const s = await this.ds.getRepository(Skill).save(dto);
    await this.audit.log(actor, 'skill.create', 'skill', s.id, dto);
    return s;
  }
  async removeSkill(id: string, actor: Actor) {
    await this.ds.getRepository(Skill).softDelete(id);
    await this.audit.log(actor, 'skill.delete', 'skill', id);
    return { ok: true };
  }
}

/** Material as returned to clients: storage keys are never exposed. */
export function publicMaterial(m: Material) {
  return {
    id: m.id,
    lessonId: m.lessonId,
    title: m.title,
    kind: m.kind,
    status: m.status,
    pages: m.pages,
    version: m.version,
    rootId: m.rootId,
    originalName: m.originalName,
    mimeType: m.mimeType,
    size: m.size,
    error: m.status === MaterialStatus.FAILED ? m.error : null,
    sortOrder: m.sortOrder,
    createdAt: m.createdAt,
  };
}

/** Built-in quiz for lesson N; tournaments (every 8th lesson) mix one question from each of the previous seven lessons. */
export function wedoQuizFor(number: number): QuizQuestion[] {
  const own = WEDO_QUIZZES[number];
  if (own) return own;
  if (number % 8 !== 0) return [];
  const mixed: QuizQuestion[] = [];
  for (let n = number - 7; n < number; n++) if (WEDO_QUIZZES[n]?.[0]) mixed.push(WEDO_QUIZZES[n][0]);
  for (let n = number - 7; n < number && mixed.length < 10; n++) if (WEDO_QUIZZES[n]?.[1]) mixed.push(WEDO_QUIZZES[n][1]);
  return mixed;
}
