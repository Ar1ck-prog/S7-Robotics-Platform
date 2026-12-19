import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, In } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Lesson, LessonStatus } from '../center/center.entities';
import { renumberLessons } from '../center/lessons.service';
import { Actor, SYSTEM_ACTOR } from '../common/actor';
import { loadEnv } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { Role } from '../users/user.entity';
import { Material, MaterialStatus, MaterialView, MethodologyLesson, Program, Skill } from './methodology.entities';
import { publicMaterial } from './programs.service';
import { isAdminRole } from '../users/user.entity';

export type MethodologyState =
  | { state: 'open'; releaseAt: string; lesson: Record<string, unknown> }
  | { state: 'locked'; releaseAt: string; programNumber: number | null }
  | { state: 'no_program' | 'no_number' | 'missing' | 'cancelled' | 'hidden'; programNumber: number | null };

/**
 * Who may see which methodology and when:
 *  - admin: everything, any time;
 *  - mentor: only for a group lesson assigned to them (own or substitution),
 *    from `startsAt − methodology.releaseHoursBefore` (default 12 h), never the original file;
 *  - parent: never (parents see the lesson summary through feedback).
 */
@Injectable()
export class MethodologyAccessService {
  private readonly log = new Logger('MethodologyAccess');

  constructor(
    private readonly ds: DataSource,
    private readonly access: AccessService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async releaseAt(startsAt: Date) {
    const hours = await this.settings.get('methodology.releaseHoursBefore');
    return new Date(startsAt.getTime() - hours * 3600_000);
  }

  /**
   * The whole program as the mentor of a session sees it: every lesson (topic only), which numbers the group
   * has already held, the one the schedule gives this session and the one chosen for it.
   */
  async programOverview(actor: Actor, groupLessonId: string) {
    if (actor.role === Role.PARENT) throw new ForbiddenException('Методика доступна только менторам');
    const lesson = await this.access.assertLesson(actor, groupLessonId);
    const programId = lesson.group.programId;
    if (!programId) return { programId: null, lessons: [], current: null, scheduled: null, manual: null, canPick: false };
    const program = await this.ds.getRepository(Program).findOne({ where: { id: programId } });
    const admin = isAdminRole(actor.role);
    const lessons = await this.ds
      .getRepository(MethodologyLesson)
      .find({ where: { programId }, order: { number: 'ASC' }, select: { id: true, number: true, topic: true, isHidden: true, quiz: true } });
    const sessions: { id: string; starts_at: Date; status: string; program_number: number | null }[] = await this.ds.query(
      `SELECT id, starts_at, status, program_number FROM lessons
        WHERE group_id = $1 AND deleted_at IS NULL AND status <> 'cancelled' ORDER BY starts_at, created_at`,
      [lesson.groupId],
    );
    const idx = sessions.findIndex((x) => x.id === lesson.id);
    const prev = idx > 0 ? sessions[idx - 1].program_number : null;
    const scheduled = idx < 0 ? null : prev != null ? prev + 1 : (lesson.group.programStartNumber ?? 1);
    const held = new Map<number, string>();
    for (const x of sessions)
      if (x.program_number != null && x.id !== lesson.id && (x.status === LessonStatus.DONE || new Date(x.starts_at) < lesson.startsAt))
        held.set(x.program_number, new Date(x.starts_at).toISOString());
    return {
      programId,
      programName: program?.name ?? null,
      description: program?.description ?? null,
      current: lesson.programNumber,
      scheduled,
      manual: lesson.programNumberManual,
      canPick: lesson.status !== LessonStatus.CANCELLED,
      lessons: lessons
        .filter((l) => admin || !l.isHidden)
        .map((l) => ({ number: l.number, topic: l.topic, hasQuiz: !!l.quiz?.length, heldAt: held.get(l.number) ?? null })),
    };
  }

  /** Outline of another program lesson so the mentor can decide what to teach (no materials, no stage texts). */
  async programLessonOutline(actor: Actor, groupLessonId: string, number: number) {
    const lesson = await this.access.assertLesson(actor, groupLessonId);
    if (!lesson.group.programId) throw new NotFoundException('У группы нет программы');
    const ml = await this.ds.getRepository(MethodologyLesson).findOne({ where: { programId: lesson.group.programId, number } });
    if (!ml || (ml.isHidden && !isAdminRole(actor.role))) throw new NotFoundException('Урок не найден');
    return {
      number: ml.number,
      topic: ml.topic,
      goals: ml.goals,
      plan: (ml.plan ?? []).map((s) => ({ title: s.title, minutes: s.minutes })),
      hasQuiz: !!ml.quiz?.length,
    };
  }

  /**
   * Teach program lesson `number` at this session (null = back to the schedule). Later sessions follow on from it.
   * The group's mentor (or the substitute of this session) and admins may do it.
   */
  async pickProgramLesson(actor: Actor, groupLessonId: string, number: number | null) {
    if (actor.role === Role.PARENT) throw new ForbiddenException('Нет доступа');
    const lesson = await this.access.assertLesson(actor, groupLessonId);
    if (!lesson.group.programId) throw new BadRequestException('У группы нет программы');
    if (lesson.status === LessonStatus.CANCELLED) throw new BadRequestException('Занятие отменено');
    if (number != null) {
      const ml = await this.ds.getRepository(MethodologyLesson).findOne({ where: { programId: lesson.group.programId, number } });
      if (!ml || (ml.isHidden && !isAdminRole(actor.role))) throw new BadRequestException(`В программе нет урока ${number}`);
    }
    const before = lesson.programNumber;
    await this.ds.transaction(async (m) => {
      await m.update(Lesson, lesson.id, { programNumberManual: number });
      await renumberLessons(m, lesson.groupId);
    });
    await this.audit.log(actor, 'lesson.program_pick', 'lesson', lesson.id, { groupId: lesson.groupId, from: before, to: number });
    return this.programOverview(actor, groupLessonId);
  }

  /** Methodology for a group lesson, respecting the release time. */
  async forGroupLesson(actor: Actor, groupLessonId: string): Promise<MethodologyState> {
    if (actor.role === Role.PARENT) throw new ForbiddenException('Методика доступна только менторам');
    const lesson = await this.access.assertLesson(actor, groupLessonId);
    const releaseAt = await this.releaseAt(lesson.startsAt);
    if (lesson.status === LessonStatus.CANCELLED) return { state: 'cancelled', programNumber: null };
    if (!lesson.group.programId) return { state: 'no_program', programNumber: lesson.programNumber };
    if (!lesson.programNumber) return { state: 'no_number', programNumber: null };
    if (!isAdminRole(actor.role) && Date.now() < releaseAt.getTime())
      return { state: 'locked', releaseAt: releaseAt.toISOString(), programNumber: lesson.programNumber };
    const ml = await this.ds
      .getRepository(MethodologyLesson)
      .findOne({ where: { programId: lesson.group.programId, number: lesson.programNumber }, relations: { program: true } });
    if (!ml) return { state: 'missing', programNumber: lesson.programNumber };
    if (ml.isHidden && !isAdminRole(actor.role)) return { state: 'hidden', programNumber: lesson.programNumber };
    const materials = await this.ds
      .getRepository(Material)
      .find({ where: { lessonId: ml.id, isCurrent: true }, order: { sortOrder: 'ASC', createdAt: 'ASC' } });
    const skills = ml.skillIds.length ? await this.ds.getRepository(Skill).find({ where: { id: In(ml.skillIds) } }) : [];
    return {
      state: 'open',
      releaseAt: releaseAt.toISOString(),
      lesson: {
        id: ml.id,
        number: ml.number,
        topic: ml.topic,
        goals: ml.goals,
        plan: ml.plan,
        equipment: ml.equipment,
        parentSummary: ml.parentSummary,
        homework: ml.homework,
        quiz: ml.quiz ?? [],
        skills,
        program: { id: ml.program.id, name: ml.program.name, description: ml.program.description },
        materials: materials.map(publicMaterial),
      },
    };
  }

  /** Throws unless the actor may view this material now. Returns the material and the group lesson context. */
  async assertMaterial(actor: Actor, materialId: string, groupLessonId?: string | null) {
    const material = await this.ds.getRepository(Material).findOne({ where: { id: materialId } });
    if (!material) throw new NotFoundException('Материал не найден');
    if (isAdminRole(actor.role)) return { material, groupLessonId: groupLessonId ?? null };
    if (actor.role !== Role.MENTOR || !groupLessonId) throw new ForbiddenException('Нет доступа к материалу');
    const state = await this.forGroupLesson(actor, groupLessonId);
    if (state.state !== 'open') throw new ForbiddenException(state.state === 'locked' ? 'Методика ещё закрыта' : 'Нет доступа к материалу');
    if ((state.lesson.id as string) !== material.lessonId) throw new ForbiddenException('Материал не относится к этому уроку');
    if (!material.isCurrent) throw new ForbiddenException('Это старая версия материала');
    return { material, groupLessonId };
  }

  /** Records a page view and alerts admins when someone flips through pages unusually fast. */
  async logView(actor: Actor, materialId: string, groupLessonId: string | null, page: number | null, ip: string | null) {
    await this.ds.getRepository(MaterialView).insert({ materialId, userId: actor.id, groupLessonId, page, ip });
    if (isAdminRole(actor.role)) return;
    const max = await this.settings.get('methodology.maxPagesPerMinute');
    const [{ n }] = await this.ds.query(`SELECT count(*)::int AS n FROM material_views WHERE user_id = $1 AND created_at > now() - interval '1 minute'`, [
      actor.id,
    ]);
    if (n > max) {
      const bucket = Math.floor(Date.now() / 600_000);
      const sent = await this.notifications.notifyAdmins({
        type: 'methodology.suspicious',
        title: 'Подозрительно быстрый просмотр методики',
        body: `${actor.fullName}: ${n} страниц за минуту (порог ${max}).`,
        link: `/admin/methodology?views=${actor.id}`,
        dedupKey: `suspicious:${actor.id}:${bucket}`,
        data: { userId: actor.id, materialId, pagesPerMinute: n },
      });
      if (sent.length) await this.audit.log(actor, 'methodology.suspicious', 'user', actor.id, { pagesPerMinute: n, materialId });
    }
  }

  async views(q: { materialId?: string; userId?: string; page?: number }) {
    const page = q.page ?? 1;
    const params: unknown[] = [];
    const where: string[] = ['v.deleted_at IS NULL'];
    if (q.materialId) where.push(`v.material_id = $${params.push(q.materialId)}`);
    if (q.userId) where.push(`v.user_id = $${params.push(q.userId)}`);
    const rows = await this.ds.query(
      `SELECT v.id, v.created_at AS "createdAt", v.page, v.ip, v.group_lesson_id AS "groupLessonId",
              u.id AS "userId", u.full_name AS "userName", u.role,
              m.id AS "materialId", m.title AS "materialTitle", ml.number AS "lessonNumber", ml.topic AS "lessonTopic", g.name AS "groupName"
         FROM material_views v
         JOIN users u ON u.id = v.user_id
         JOIN materials m ON m.id = v.material_id
         JOIN methodology_lessons ml ON ml.id = m.lesson_id
         LEFT JOIN lessons l ON l.id = v.group_lesson_id
         LEFT JOIN groups g ON g.id = l.group_id
        WHERE ${where.join(' AND ')}
        ORDER BY v.created_at DESC LIMIT 100 OFFSET ${(page - 1) * 100}`,
      params,
    );
    const summary = await this.ds.query(
      `SELECT u.id AS "userId", u.full_name AS "userName", count(*)::int AS views, max(v.created_at) AS "lastAt"
         FROM material_views v JOIN users u ON u.id = v.user_id
        WHERE v.created_at > now() - interval '30 days' AND u.role <> 'ADMIN'
        GROUP BY u.id, u.full_name ORDER BY views DESC LIMIT 20`,
    );
    return { items: rows, summary, page };
  }

  /** Every 5 minutes: tell mentors that methodology for their upcoming lesson is now open. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async cronRelease() {
    if (loadEnv().NODE_ENV === 'test') return;
    await this.runReleaseNotifications().catch((e) => this.log.error(`release notifications: ${(e as Error).message}`));
  }

  async runReleaseNotifications() {
    const hours = await this.settings.get('methodology.releaseHoursBefore');
    const rows: { id: string; mentor_id: string; starts_at: Date; program_number: number; group_name: string; topic: string }[] = await this.ds.query(
      `SELECT l.id, coalesce(l.mentor_id, g.mentor_id) AS mentor_id, l.starts_at, l.program_number, g.name AS group_name, ml.topic
         FROM lessons l
         JOIN groups g ON g.id = l.group_id AND g.deleted_at IS NULL
         JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = l.program_number AND ml.deleted_at IS NULL
        WHERE l.deleted_at IS NULL AND l.status = 'planned' AND l.methodology_notified_at IS NULL
          AND coalesce(l.mentor_id, g.mentor_id) IS NOT NULL
          AND l.starts_at > now() AND l.starts_at <= now() + make_interval(hours => $1)`,
      [hours],
    );
    for (const r of rows) {
      const when = new Intl.DateTimeFormat('ru-RU', {
        timeZone: 'Asia/Almaty',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(r.starts_at);
      await this.notifications.notify([r.mentor_id], {
        type: 'methodology.released',
        title: `Методика открыта: урок №${r.program_number}`,
        body: `${r.group_name}, ${when} — «${r.topic}»`,
        link: `/mentor/lesson/${r.id}`,
        dedupKey: `release:${r.id}:${new Date(r.starts_at).getTime()}`,
        external: true,
      });
      await this.ds.getRepository(Lesson).update(r.id, { methodologyNotifiedAt: new Date() });
    }
    if (rows.length) await this.audit.log(SYSTEM_ACTOR, 'methodology.release_notify', 'lesson', null, { count: rows.length });
    return rows.length;
  }

  readyMaterialOrThrow(m: Material) {
    if (m.status !== MaterialStatus.READY || !m.outputPrefix) throw new NotFoundException('Материал ещё обрабатывается');
  }
}
