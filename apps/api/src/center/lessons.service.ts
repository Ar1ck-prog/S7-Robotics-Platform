import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, MoreThan } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { addDays, daysBetween, isoWeekday, localDate, localTime, zonedToUtc } from '../common/time';
import { Role } from '../users/user.entity';
import { CancelLessonDto, CreateLessonDto, GenerateLessonsDto, LessonQuery, UpdateLessonDto } from './center.dto';
import { Group, Lesson, LessonStatus } from './center.entities';
import { isAdminRole } from '../users/user.entity';

export interface LessonView {
  id: string;
  groupId: string;
  groupName: string;
  courseName: string;
  courseColor: string;
  branchName: string | null;
  startsAt: Date;
  endsAt: Date;
  date: string;
  startTime: string;
  status: LessonStatus;
  mentorId: string | null;
  mentorName: string | null;
  isSubstitution: boolean;
  programNumber: number | null;
  programId: string | null;
  originalStartsAt: Date | null;
  cancelReason: string | null;
  cancelledByCenter: boolean;
  room: string | null;
  feedbackSentAt: Date | null;
  studentsCount?: number;
}

/**
 * Program numbering: the n-th non-cancelled lesson of the group gets program lesson n
 * (offset by group.programStartNumber). Called after every change of the lesson list.
 */
export async function renumberLessons(m: EntityManager, groupId: string) {
  const [g]: { start: number | null }[] = await m.query(`SELECT program_start_number AS start FROM groups WHERE id = $1`, [groupId]);
  const rows: { id: string; manual: number | null; number: number | null }[] = await m.query(
    `SELECT l.id, l.program_number_manual AS manual, l.program_number AS number
       FROM lessons l
      WHERE l.group_id = $1 AND l.deleted_at IS NULL AND l.status <> 'cancelled'
      ORDER BY l.starts_at, l.created_at`,
    [groupId],
  );
  // n-th held/planned session = program lesson start + n − 1, unless a session was switched to another lesson:
  // then it gets that lesson and the sessions after it continue from there.
  let n = (g?.start ?? 1) - 1;
  const ids: string[] = [];
  const numbers: number[] = [];
  for (const r of rows) {
    n = r.manual ?? n + 1;
    if (r.number !== n) {
      ids.push(r.id);
      numbers.push(n);
    }
  }
  if (ids.length)
    await m.query(
      `UPDATE lessons SET program_number = x.n FROM unnest($1::uuid[], $2::int[]) AS x(id, n) WHERE lessons.id = x.id`,
      [ids, numbers],
    );
  await m.query(`UPDATE lessons SET program_number = NULL WHERE group_id = $1 AND status = 'cancelled'`, [groupId]);
}

@Injectable()
export class LessonsService {
  constructor(
    private readonly ds: DataSource,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** See renumberLessons. */
  async renumber(groupId: string, manager?: EntityManager) {
    await renumberLessons(manager ?? this.ds.manager, groupId);
  }

  private baseQuery() {
    return this.ds
      .getRepository(Lesson)
      .createQueryBuilder('l')
      .innerJoin('l.group', 'g')
      .innerJoin('g.course', 'c')
      .leftJoin('g.branch', 'b')
      .leftJoin('l.mentor', 'm')
      .select([
        'l.id AS id',
        'l.group_id AS "groupId"',
        'g.name AS "groupName"',
        'c.name AS "courseName"',
        'c.color AS "courseColor"',
        'b.name AS "branchName"',
        'l.starts_at AS "startsAt"',
        'l.ends_at AS "endsAt"',
        'l.status AS status',
        'l.mentor_id AS "mentorId"',
        'm.full_name AS "mentorName"',
        '(l.mentor_id IS DISTINCT FROM g.mentor_id) AS "isSubstitution"',
        'l.program_number AS "programNumber"',
        'g.program_id AS "programId"',
        'l.original_starts_at AS "originalStartsAt"',
        'l.cancel_reason AS "cancelReason"',
        'l.cancelled_by_center AS "cancelledByCenter"',
        'COALESCE(l.room, g.room) AS room',
        'l.feedback_sent_at AS "feedbackSentAt"',
        `(SELECT count(*)::int FROM group_enrollments e WHERE e.group_id = l.group_id AND e.deleted_at IS NULL
            AND e.start_date <= (l.starts_at AT TIME ZONE 'Asia/Almaty')::date
            AND (e.end_date IS NULL OR e.end_date >= (l.starts_at AT TIME ZONE 'Asia/Almaty')::date)) AS "studentsCount"`,
      ])
      .where('l.deleted_at IS NULL')
      .andWhere('g.deleted_at IS NULL');
  }

  private view(row: Omit<LessonView, 'date' | 'startTime'>): LessonView {
    const startsAt = new Date(row.startsAt);
    return { ...row, startsAt, endsAt: new Date(row.endsAt), date: localDate(startsAt), startTime: localTime(startsAt) };
  }

  /** Role-aware list: admin — everything (filters), mentor — own lessons, parent — children's groups. */
  async list(actor: Actor, q: LessonQuery): Promise<LessonView[]> {
    if (daysBetween(q.from, q.to) > 400) throw new BadRequestException('Слишком большой период');
    const qb = this.baseQuery()
      .andWhere('l.starts_at >= :from', { from: zonedToUtc(q.from, '00:00') })
      .andWhere('l.starts_at < :to', { to: zonedToUtc(addDays(q.to, 1), '00:00') })
      .orderBy('l.startsAt', 'ASC');
    if (q.groupId) qb.andWhere('l.group_id = :gid', { gid: q.groupId });
    if (q.branchId) qb.andWhere('g.branch_id = :bid', { bid: q.branchId });
    if (isAdminRole(actor.role)) {
      if (q.mentorId) qb.andWhere('l.mentor_id = :mid', { mid: q.mentorId });
      if (q.studentId)
        qb.andWhere(`EXISTS (SELECT 1 FROM group_enrollments e WHERE e.group_id = l.group_id AND e.student_id = :sid AND e.deleted_at IS NULL)`, {
          sid: q.studentId,
        });
    } else if (actor.role === Role.MENTOR) {
      qb.andWhere('l.mentor_id = :me', { me: actor.id });
    } else {
      const ids = await this.access.parentStudentIds(actor.id);
      const studentIds = q.studentId ? ids.filter((i) => i === q.studentId) : ids;
      if (!studentIds.length) return [];
      qb.andWhere(
        `EXISTS (SELECT 1 FROM group_enrollments e WHERE e.group_id = l.group_id AND e.deleted_at IS NULL AND e.student_id IN (:...sids)
           AND e.start_date <= (l.starts_at AT TIME ZONE 'Asia/Almaty')::date
           AND (e.end_date IS NULL OR e.end_date >= (l.starts_at AT TIME ZONE 'Asia/Almaty')::date))`,
        { sids: studentIds },
      );
    }
    const rows = await qb.getRawMany();
    return rows.map((r) => this.view(r));
  }

  async getView(lessonId: string): Promise<LessonView> {
    const row = await this.baseQuery().andWhere('l.id = :id', { id: lessonId }).getRawOne();
    return this.view(row);
  }

  async create(dto: CreateLessonDto, actor: Actor) {
    const group = await this.ds.getRepository(Group).findOneByOrFail({ id: dto.groupId });
    const startsAt = zonedToUtc(dto.date, dto.startTime);
    const lesson = await this.ds.transaction(async (m) => {
      const l = await m.save(
        m.create(Lesson, {
          groupId: group.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + dto.durationMin * 60000),
          mentorId: group.mentorId,
          status: LessonStatus.PLANNED,
        }),
      );
      await this.renumber(group.id, m);
      return l;
    });
    await this.audit.log(actor, 'lesson.create', 'lesson', lesson.id, { ...dto });
    return this.getView(lesson.id);
  }

  /** Builds the calendar of a group for a period from its weekly template. Idempotent. */
  async generate(groupId: string, dto: GenerateLessonsDto, actor: Actor) {
    const group = await this.ds.getRepository(Group).findOneByOrFail({ id: groupId });
    if (!group.schedule?.length) throw new BadRequestException('У группы не задано расписание');
    if (dto.to < dto.from) throw new BadRequestException('Дата окончания раньше начала');
    if (daysBetween(dto.from, dto.to) > 400) throw new BadRequestException('Не больше 400 дней за раз');

    const result = await this.ds.transaction(async (m) => {
      let removed = 0;
      if (dto.replaceFuturePlanned) {
        const res = await m.query(
          `UPDATE lessons SET deleted_at = now()
            WHERE group_id = $1 AND deleted_at IS NULL AND status = 'planned' AND starts_at > now()
              AND starts_at >= $2 AND feedback_sent_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.lesson_id = lessons.id)`,
          [groupId, zonedToUtc(dto.from, '00:00')],
        );
        removed = res[1] ?? 0;
      }
      const existing = await m.find(Lesson, {
        where: { groupId, startsAt: MoreThan(zonedToUtc(addDays(dto.from, -1), '00:00')) },
        select: { id: true, startsAt: true },
      });
      const taken = new Set(existing.map((l) => l.startsAt.getTime()));
      const toCreate: Partial<Lesson>[] = [];
      for (let d = dto.from; d <= dto.to; d = addDays(d, 1)) {
        if (group.startDate && d < group.startDate) continue;
        if (group.endDate && d > group.endDate) continue;
        const wd = isoWeekday(d);
        for (const slot of group.schedule.filter((s) => s.weekday === wd)) {
          const startsAt = zonedToUtc(d, slot.startTime);
          if (taken.has(startsAt.getTime())) continue;
          taken.add(startsAt.getTime());
          toCreate.push({
            groupId,
            startsAt,
            endsAt: new Date(startsAt.getTime() + slot.durationMin * 60000),
            mentorId: group.mentorId,
            status: LessonStatus.PLANNED,
          });
        }
      }
      if (toCreate.length) await m.insert(Lesson, toCreate);
      await this.renumber(groupId, m);
      return { created: toCreate.length, removed };
    });
    await this.audit.log(actor, 'lesson.generate', 'group', groupId, { ...dto, ...result });
    return result;
  }

  async cancel(lessonId: string, dto: CancelLessonDto, actor: Actor) {
    const lesson = await this.access.assertLesson(actor, lessonId);
    if (!isAdminRole(actor.role)) throw new BadRequestException('Отменять занятия может только администратор');
    if (lesson.status === LessonStatus.CANCELLED) return this.getView(lessonId);
    await this.ds.transaction(async (m) => {
      await m.update(Lesson, lessonId, { status: LessonStatus.CANCELLED, cancelReason: dto.reason, cancelledByCenter: dto.byCenter });
      await this.renumber(lesson.groupId, m);
    });
    await this.audit.log(actor, 'lesson.cancel', 'lesson', lessonId, { ...dto });
    return this.getView(lessonId);
  }

  async restore(lessonId: string, actor: Actor) {
    const lesson = await this.access.assertLesson(actor, lessonId);
    await this.ds.transaction(async (m) => {
      await m.update(Lesson, lessonId, { status: LessonStatus.PLANNED, cancelReason: null, cancelledByCenter: false });
      await this.renumber(lesson.groupId, m);
    });
    await this.audit.log(actor, 'lesson.restore', 'lesson', lessonId);
    return this.getView(lessonId);
  }

  /** Reschedule (date/time), substitute mentor, change room. Admin only. */
  async update(lessonId: string, dto: UpdateLessonDto, actor: Actor) {
    const lesson = await this.access.assertLesson(actor, lessonId);
    const patch: Partial<Lesson> = {};
    if (dto.date || dto.startTime || dto.durationMin) {
      const date = dto.date ?? localDate(lesson.startsAt);
      const time = dto.startTime ?? localTime(lesson.startsAt);
      const duration = dto.durationMin ?? Math.round((lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60000);
      const startsAt = zonedToUtc(date, time);
      if (startsAt.getTime() !== lesson.startsAt.getTime()) {
        patch.startsAt = startsAt;
        patch.originalStartsAt = lesson.originalStartsAt ?? lesson.startsAt;
        patch.methodologyNotifiedAt = null;
      }
      patch.endsAt = new Date(startsAt.getTime() + duration * 60000);
    }
    if (dto.mentorId !== undefined) {
      patch.mentorId = dto.mentorId;
      patch.methodologyNotifiedAt = null;
    }
    if (dto.room !== undefined) patch.room = dto.room;
    await this.ds.transaction(async (m) => {
      await m.update(Lesson, lessonId, patch);
      if (patch.startsAt) await this.renumber(lesson.groupId, m);
    });
    await this.audit.log(actor, patch.mentorId !== undefined ? 'lesson.substitute' : 'lesson.update', 'lesson', lessonId, {
      before: { startsAt: lesson.startsAt, mentorId: lesson.mentorId, room: lesson.room },
      after: dto,
    });
    return this.getView(lessonId);
  }

  async remove(lessonId: string, actor: Actor) {
    const lesson = await this.access.assertLesson(actor, lessonId);
    const marked = await this.ds.query(`SELECT 1 FROM attendance WHERE lesson_id = $1 LIMIT 1`, [lessonId]);
    if (marked.length) throw new BadRequestException('У занятия есть отметки посещаемости — его можно только отменить');
    await this.ds.transaction(async (m) => {
      await m.softDelete(Lesson, lessonId);
      await this.renumber(lesson.groupId, m);
    });
    await this.audit.log(actor, 'lesson.delete', 'lesson', lessonId);
    return { ok: true };
  }

  /** When the group's mentor changes, future planned lessons move to the new mentor (substitutions are kept). */
  async reassignFuture(groupId: string, oldMentorId: string | null, newMentorId: string | null, m: EntityManager) {
    await m.query(
      `UPDATE lessons SET mentor_id = $3, methodology_notified_at = NULL
        WHERE group_id = $1 AND deleted_at IS NULL AND status = 'planned' AND starts_at > now()
          AND (mentor_id IS NOT DISTINCT FROM $2)`,
      [groupId, oldMentorId, newMentorId],
    );
  }

  async byIds(ids: string[]) {
    if (!ids.length) return [];
    return this.ds.getRepository(Lesson).find({ where: { id: In(ids) } });
  }
}
