import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import sharp from 'sharp';
import { DataSource, IsNull } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Lesson, LessonStatus } from '../center/center.entities';
import { Actor } from '../common/actor';
import { loadEnv } from '../config/env';
import { Skill } from '../methodology/methodology.entities';
import { MethodologyAccessService } from '../methodology/methodology-access.service';
import { RELEASE_COLUMNS, releaseOfRow, type ReleaseRow } from '../methodology/release';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { StorageService } from '../storage/storage.service';
import { Role } from '../users/user.entity';
import { Attendance, AttendanceStatus, FeedbackMedia, LessonFeedback } from './classwork.entities';
import { AttendanceItemDto, FeedbackDto } from './classwork.dto';
import { isAdminRole } from '../users/user.entity';

const ALMATY = 'Asia/Almaty';
/** Attendance may be marked from 30 minutes before the start. */
const EARLY_MARK_MS = 30 * 60_000;
const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.gif'];
const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.webm'];

export interface UploadedFile {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
}

/** "YYYY-MM-DD" of a timestamp in Almaty. */
export function almatyDate(d: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ALMATY }).format(d);
}

/**
 * Everything a mentor does on the lesson screen: roster, attendance, feedback, sending to parents.
 * Access: the lesson's mentor (own group or substitution) and admins.
 */
@Injectable()
export class ClassworkService {
  private readonly env = loadEnv();
  private readonly mediaSecret = `${this.env.JWT_ACCESS_SECRET}:fbmedia`;

  constructor(
    private readonly ds: DataSource,
    private readonly access: AccessService,
    private readonly methodology: MethodologyAccessService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly jwt: JwtService,
  ) {}

  // ---------- today ----------

  /** Lessons of the day for the mentor (admins: all lessons of the centre), with progress flags. */
  async day(actor: Actor, date?: string) {
    const day = date ?? almatyDate(new Date());
    const params: unknown[] = [day];
    let where = `(l.starts_at AT TIME ZONE '${ALMATY}')::date = $1::date`;
    if (actor.role === Role.MENTOR) where += ` AND COALESCE(l.mentor_id, g.mentor_id) = $${params.push(actor.id)}`;
    return { date: day, lessons: await this.lessonCards(actor, where, params) };
  }

  /**
   * «Lesson of the week» for programs that open a new lesson every Saturday: for each group of the mentor, the
   * session whose methodology opened last. It stays here all week (and over holidays), not only on the lesson day.
   */
  async week(actor: Actor) {
    if (actor.role !== Role.MENTOR) return { lessons: [] };
    const cards = await this.lessonCards(
      actor,
      `COALESCE(l.mentor_id, g.mentor_id) = $1 AND l.status <> 'cancelled' AND l.program_number IS NOT NULL
         AND g.deleted_at IS NULL AND g.status <> 'archived' AND l.starts_at > now() - interval '14 days'
         AND EXISTS (SELECT 1 FROM programs wp WHERE wp.id = g.program_id AND wp.weekly_release)`,
      [actor.id],
    );
    const latest = new Map<string, (typeof cards)[number]>();
    for (const c of cards) if (new Date(c.methodologyAt).getTime() <= Date.now()) latest.set(c.groupId, c);
    return { lessons: [...latest.values()] };
  }

  /** Lesson cards for the mentor's lists, ordered by start. */
  private async lessonCards(actor: Actor, where: string, params: unknown[]) {
    const rows: (ReleaseRow & { groupId: string; mentorId: string | null; groupMentorId: string | null; topic: string | null; topicHidden: boolean | null })[] = await this.ds.query(
      `SELECT l.id, l.starts_at AS "startsAt", l.ends_at AS "endsAt", l.status, l.program_number AS "programNumber", l.room,
              l.feedback_sent_at AS "feedbackSentAt", l.mentor_id AS "mentorId",
              g.id AS "groupId", g.name AS "groupName", g.mentor_id AS "groupMentorId", g.program_id AS "programId",
              c.name AS "courseName", c.color AS "courseColor", b.name AS "branchName",
              m.full_name AS "mentorName",
              ml.topic AS "topic", ml.is_hidden AS "topicHidden",
              (SELECT count(*)::int FROM group_enrollments e
                 WHERE e.group_id = g.id AND e.deleted_at IS NULL AND e.start_date <= (l.starts_at AT TIME ZONE '${ALMATY}')::date
                   AND (e.end_date IS NULL OR e.end_date >= (l.starts_at AT TIME ZONE '${ALMATY}')::date)) AS "studentsCount",
              (SELECT count(*)::int FROM attendance a WHERE a.lesson_id = l.id) AS "markedCount",
              (SELECT count(*)::int FROM attendance a WHERE a.lesson_id = l.id AND a.status IN ('present','late')) AS "presentCount",
              ${RELEASE_COLUMNS}
         FROM lessons l
         JOIN groups g ON g.id = l.group_id
         JOIN courses c ON c.id = g.course_id
         LEFT JOIN branches b ON b.id = g.branch_id
         LEFT JOIN users m ON m.id = COALESCE(l.mentor_id, g.mentor_id)
         LEFT JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = l.program_number AND ml.deleted_at IS NULL
        WHERE l.deleted_at IS NULL AND ${where}
        ORDER BY l.starts_at`,
      params,
    );
    const hours = await this.settings.get('methodology.releaseHoursBefore');
    return rows.map(({ prevStartsAt, ...r }) => ({
      ...r,
      substitution: !!r.mentorId && r.mentorId !== r.groupMentorId,
      topic: r.topicHidden && !isAdminRole(actor.role) ? null : r.topic,
      methodologyAt: releaseOfRow({ startsAt: r.startsAt, weeklyRelease: r.weeklyRelease, prevStartsAt }, hours).toISOString(),
    }));
  }

  // ---------- lesson workspace ----------

  private async editWindow(actor: Actor, lesson: Lesson) {
    if (isAdminRole(actor.role)) return { canEdit: true, editableUntil: null as string | null, reason: null as string | null };
    const hours = await this.settings.get('attendance.mentorEditHours');
    const until = new Date(lesson.endsAt.getTime() + hours * 3600_000);
    if (lesson.status === LessonStatus.CANCELLED) return { canEdit: false, editableUntil: until.toISOString(), reason: 'Занятие отменено' };
    if (Date.now() < lesson.startsAt.getTime() - EARLY_MARK_MS)
      return { canEdit: false, editableUntil: until.toISOString(), reason: 'Отметить можно за 30 минут до начала' };
    if (Date.now() > until.getTime())
      return { canEdit: false, editableUntil: until.toISOString(), reason: `Прошло больше ${hours} ч — исправить может только администратор` };
    return { canEdit: true, editableUntil: until.toISOString(), reason: null };
  }

  /** Children who belong to the group on the lesson date (transfers keep history correct). */
  private roster(groupId: string, date: string) {
    return this.ds.query(
      `SELECT s.id, s.full_name AS "fullName", s.birth_date AS "birthDate", s.photo_key IS NOT NULL AS "hasPhoto", s.notes,
              e.start_date AS "since"
         FROM group_enrollments e JOIN students s ON s.id = e.student_id AND s.deleted_at IS NULL
        WHERE e.group_id = $1 AND e.deleted_at IS NULL AND e.start_date <= $2::date AND (e.end_date IS NULL OR e.end_date >= $2::date)
        ORDER BY s.full_name`,
      [groupId, date],
    ) as Promise<{ id: string; fullName: string; birthDate: string | null; hasPhoto: boolean; notes: string | null; since: string }[]>;
  }

  async workspace(actor: Actor, lessonId: string) {
    const lesson = await this.access.assertLesson(actor, lessonId);
    const [group] = await this.ds.query(
      `SELECT g.id, g.name, g.mentor_id AS "mentorId", g.program_id AS "programId", c.name AS "courseName", c.color AS "courseColor",
              b.name AS "branchName", m.full_name AS "mentorName", lm.full_name AS "lessonMentorName"
         FROM groups g JOIN courses c ON c.id = g.course_id LEFT JOIN branches b ON b.id = g.branch_id
         LEFT JOIN users m ON m.id = g.mentor_id LEFT JOIN users lm ON lm.id = $2
        WHERE g.id = $1`,
      [lesson.groupId, lesson.mentorId],
    );
    const date = almatyDate(lesson.startsAt);
    const [students, marks, feedback, methodology, window, nav, templates] = await Promise.all([
      this.roster(lesson.groupId, date),
      this.ds.getRepository(Attendance).find({ where: { lessonId } }),
      this.ds.getRepository(LessonFeedback).find({ where: { lessonId } }),
      this.methodology.forGroupLesson(actor, lessonId),
      this.editWindow(actor, lesson),
      this.ds.query(
        `SELECT
           (SELECT id FROM lessons WHERE group_id = $1 AND deleted_at IS NULL AND starts_at < $2 ORDER BY starts_at DESC LIMIT 1) AS prev,
           (SELECT id FROM lessons WHERE group_id = $1 AND deleted_at IS NULL AND starts_at > $2 ORDER BY starts_at LIMIT 1) AS next`,
        [lesson.groupId, lesson.startsAt],
      ),
      this.settings.get('feedback.templates'),
    ]);
    const lessonSkillIds = methodology.state === 'open' ? ((methodology.lesson.skills as Skill[]) ?? []).map((s) => s.id) : [];
    const skills = await this.ds.getRepository(Skill).find({ order: { name: 'ASC' } });
    const byStudent = new Map(marks.map((m) => [m.studentId, m]));
    const fbByStudent = new Map(feedback.filter((f) => f.studentId).map((f) => [f.studentId!, f]));
    const groupFb = feedback.find((f) => !f.studentId) ?? null;
    // children marked on this lesson but no longer in the roster (e.g. moved) stay visible for history
    const extraIds = marks.map((m) => m.studentId).filter((id) => !students.some((s) => s.id === id));
    const extra = extraIds.length
      ? await this.ds.query(
          `SELECT id, full_name AS "fullName", birth_date AS "birthDate", false AS "hasPhoto", null AS notes, null AS since FROM students WHERE id = ANY($1)`,
          [extraIds],
        )
      : [];

    return {
      lesson: {
        id: lesson.id,
        startsAt: lesson.startsAt,
        endsAt: lesson.endsAt,
        status: lesson.status,
        programNumber: lesson.programNumber,
        room: lesson.room,
        cancelReason: lesson.cancelReason,
        feedbackSentAt: lesson.feedbackSentAt,
        substitution: !!lesson.mentorId && lesson.mentorId !== group.mentorId,
        mentorName: group.lessonMentorName ?? group.mentorName,
      },
      group: { id: group.id, name: group.name, courseName: group.courseName, courseColor: group.courseColor, branchName: group.branchName },
      attendance: { ...window },
      students: [...students, ...extra].map((s) => {
        const m = byStudent.get(s.id);
        const f = fbByStudent.get(s.id);
        return {
          ...s,
          inRoster: students.some((x) => x.id === s.id),
          attendance: m ? { status: m.status, comment: m.comment, markedAt: m.markedAt } : null,
          feedback: f ? { text: f.text, skillIds: f.skillIds, rating: f.rating } : null,
        };
      }),
      feedback: {
        text: groupFb?.text ?? '',
        skillIds: groupFb ? groupFb.skillIds : lessonSkillIds,
        media: await Promise.all((groupFb?.media ?? []).map((m) => this.mediaView(m))),
        sentAt: lesson.feedbackSentAt,
        updatedAt: groupFb?.updatedAt ?? null,
        templates,
      },
      skills,
      lessonSkillIds,
      methodology,
      nav: { prev: nav[0].prev as string | null, next: nav[0].next as string | null },
    };
  }

  // ---------- attendance ----------

  /**
   * Upserts marks. Offline clients send `clientTs`: a mark older than the stored one is ignored (last write wins by device time).
   * Absences (not excused) notify the child's parents once per lesson.
   */
  async saveAttendance(actor: Actor, lessonId: string, items: AttendanceItemDto[]) {
    const lesson = await this.access.assertLesson(actor, lessonId);
    const window = await this.editWindow(actor, lesson);
    if (!window.canEdit) throw new ForbiddenException(window.reason ?? 'Редактирование закрыто');
    const roster = new Set((await this.roster(lesson.groupId, almatyDate(lesson.startsAt))).map((s) => s.id));
    const existing = new Map((await this.ds.getRepository(Attendance).find({ where: { lessonId } })).map((a) => [a.studentId, a]));
    const changed: { studentId: string; from: string | null; to: string }[] = [];
    const skipped: string[] = [];

    await this.ds.transaction(async (m) => {
      for (const it of items) {
        if (!roster.has(it.studentId) && !existing.has(it.studentId)) throw new BadRequestException('Ребёнок не числится в группе на эту дату');
        const prev = existing.get(it.studentId);
        const at = it.clientTs ? new Date(it.clientTs) : new Date();
        if (prev && it.clientTs && prev.markedAt > at) {
          skipped.push(it.studentId);
          continue;
        }
        const comment = it.comment === undefined ? (prev?.comment ?? null) : it.comment?.trim() || null;
        if (prev && prev.status === it.status && prev.comment === comment) continue;
        await m
          .createQueryBuilder()
          .insert()
          .into(Attendance)
          .values({ lessonId, studentId: it.studentId, status: it.status, comment, markedById: actor.id, markedAt: at > new Date() ? new Date() : at })
          .orUpdate(['status', 'comment', 'marked_by_id', 'marked_at'], ['lesson_id', 'student_id'])
          .execute();
        changed.push({ studentId: it.studentId, from: prev?.status ?? null, to: it.status });
      }
      // a lesson with marks that already started counts as held
      if (changed.length && lesson.status === LessonStatus.PLANNED && Date.now() >= lesson.startsAt.getTime() - EARLY_MARK_MS) {
        await m.update(Lesson, lesson.id, { status: LessonStatus.DONE });
      }
    });

    if (changed.length) {
      // corrections of existing marks are audited (money and payroll depend on attendance)
      const corrections = changed.filter((c) => c.from && c.from !== c.to);
      await this.audit.log(actor, corrections.length ? 'attendance.correct' : 'attendance.mark', 'lesson', lessonId, { changes: changed });
      const absent = changed.filter((c) => c.to === AttendanceStatus.ABSENT).map((c) => c.studentId);
      if (absent.length && Date.now() >= lesson.startsAt.getTime()) await this.notifyAbsent(lesson, absent);
    }
    return { saved: changed.length, skipped, status: (await this.ds.getRepository(Lesson).findOneByOrFail({ id: lessonId })).status };
  }

  private async notifyAbsent(lesson: Lesson, studentIds: string[]) {
    const rows: { parentId: string; studentId: string; fullName: string; groupName: string }[] = await this.ds.query(
      `SELECT ps.parent_id AS "parentId", s.id AS "studentId", s.full_name AS "fullName", g.name AS "groupName"
         FROM parent_students ps JOIN students s ON s.id = ps.student_id JOIN groups g ON g.id = $2
        WHERE ps.deleted_at IS NULL AND ps.student_id = ANY($1)`,
      [studentIds, lesson.groupId],
    );
    const time = new Intl.DateTimeFormat('ru-RU', { timeZone: ALMATY, hour: '2-digit', minute: '2-digit' }).format(lesson.startsAt);
    for (const r of rows) {
      await this.notifications.notify([r.parentId], {
        type: 'attendance.absent',
        title: `${r.fullName.split(' ')[0]} не пришёл(ла) на занятие`,
        body: `${r.groupName}, ${time}. Если это ошибка или причина уважительная — напишите ментору.`,
        link: `/parent?child=${r.studentId}`,
        dedupKey: `absent:${lesson.id}:${r.studentId}`,
        data: { lessonId: lesson.id, studentId: r.studentId },
      });
    }
  }

  // ---------- feedback ----------

  private async assertFeedbackAccess(actor: Actor, lessonId: string) {
    const lesson = await this.access.assertLesson(actor, lessonId);
    if (lesson.status === LessonStatus.CANCELLED) throw new BadRequestException('Занятие отменено');
    if (!isAdminRole(actor.role) && Date.now() < lesson.startsAt.getTime() - EARLY_MARK_MS)
      throw new ForbiddenException('Фидбэк пишется во время или после занятия');
    return lesson;
  }

  async saveFeedback(actor: Actor, lessonId: string, dto: FeedbackDto) {
    const lesson = await this.assertFeedbackAccess(actor, lessonId);
    const roster = new Set((await this.roster(lesson.groupId, almatyDate(lesson.startsAt))).map((s) => s.id));
    await this.ds.transaction(async (m) => {
      const r = m.getRepository(LessonFeedback);
      if (dto.group) {
        const cur = await r.findOne({ where: { lessonId, studentId: IsNull() } });
        const patch = { text: dto.group.text ?? cur?.text ?? '', skillIds: dto.group.skillIds ?? cur?.skillIds ?? [], authorId: actor.id };
        if (cur) await r.update(cur.id, patch);
        else await r.insert({ lessonId, studentId: null, media: [], ...patch });
      }
      for (const s of dto.students ?? []) {
        if (!roster.has(s.studentId)) throw new BadRequestException('Ребёнок не числится в группе');
        const cur = await r.findOne({ where: { lessonId, studentId: s.studentId } });
        const patch = {
          text: s.text ?? cur?.text ?? '',
          skillIds: s.skillIds ?? cur?.skillIds ?? [],
          rating: s.rating === undefined ? (cur?.rating ?? null) : s.rating,
          authorId: actor.id,
        };
        if (cur) await r.update(cur.id, patch);
        else await r.insert({ lessonId, studentId: s.studentId, media: [], ...patch });
      }
    });
    return { ok: true, savedAt: new Date().toISOString() };
  }

  /** Marks feedback as sent and notifies parents of children who attended (and of those absent, so they see what was covered). */
  async sendFeedback(actor: Actor, lessonId: string) {
    const lesson = await this.assertFeedbackAccess(actor, lessonId);
    const group = await this.ds.getRepository(LessonFeedback).findOne({ where: { lessonId, studentId: IsNull() } });
    if (!group || (!group.text.trim() && !group.media.length)) throw new BadRequestException('Напишите общий текст для группы или добавьте фото');
    const resend = !!lesson.feedbackSentAt;
    // nothing changed since the last send → keep parents' notifications quiet
    const [{ last }] = await this.ds.query(`SELECT max(updated_at) AS last FROM lesson_feedback WHERE lesson_id = $1 AND deleted_at IS NULL`, [lessonId]);
    if (resend && last && new Date(last) <= lesson.feedbackSentAt!) return { sentAt: lesson.feedbackSentAt!.toISOString(), notified: 0, unchanged: true };
    await this.ds.getRepository(Lesson).update(lessonId, { feedbackSentAt: new Date() });
    const roster = await this.roster(lesson.groupId, almatyDate(lesson.startsAt));
    const parents: { parentId: string; studentId: string; childName: string }[] = roster.length
      ? await this.ds.query(
          `SELECT ps.parent_id AS "parentId", s.id AS "studentId", s.full_name AS "childName"
             FROM parent_students ps JOIN students s ON s.id = ps.student_id JOIN users u ON u.id = ps.parent_id AND u.deleted_at IS NULL
            WHERE ps.deleted_at IS NULL AND ps.student_id = ANY($1)`,
          [roster.map((s) => s.id)],
        )
      : [];
    const [g] = await this.ds.query(`SELECT name FROM groups WHERE id = $1`, [lesson.groupId]);
    const topic = await this.topicOf(lesson);
    let notified = 0;
    for (const p of parents) {
      const sent = await this.notifications.notify([p.parentId], {
        type: 'feedback.sent',
        title: resend ? `Ментор дополнил отчёт: ${p.childName.split(' ')[0]}` : `Отчёт об уроке: ${p.childName.split(' ')[0]}`,
        body: `${g.name}${topic ? ` · ${topic}` : ''}`,
        link: `/parent?child=${p.studentId}&lesson=${lessonId}`,
        // a resend after edits notifies again, but not twice for the same version
        dedupKey: `feedback:${lessonId}:${p.studentId}:${resend ? new Date(last).getTime() : 'first'}`,
        data: { lessonId, studentId: p.studentId },
      });
      notified += sent.length;
    }
    await this.audit.log(actor, resend ? 'feedback.resend' : 'feedback.send', 'lesson', lessonId, { parents: notified });
    return { sentAt: new Date().toISOString(), notified };
  }

  private async topicOf(lesson: Lesson) {
    const [r] = await this.ds.query(
      `SELECT ml.topic FROM groups g JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = $2 AND ml.deleted_at IS NULL WHERE g.id = $1`,
      [lesson.groupId, lesson.programNumber],
    );
    return (r?.topic as string | undefined) ?? null;
  }

  // ---------- feedback media ----------

  async addMedia(actor: Actor, lessonId: string, file: UploadedFile) {
    try {
      await this.assertFeedbackAccess(actor, lessonId);
      const ext = extname(file.originalname).toLowerCase();
      const isImage = IMG_EXT.includes(ext) || file.mimetype.startsWith('image/');
      const isVideo = VIDEO_EXT.includes(ext) || file.mimetype.startsWith('video/');
      if (!isImage && !isVideo) throw new BadRequestException('Можно загрузить фото или видео');
      if (isVideo && file.size > 200 * 1024 * 1024) throw new BadRequestException('Видео больше 200 МБ — обрежьте его');
      const repo = this.ds.getRepository(LessonFeedback);
      let fb = await repo.findOne({ where: { lessonId, studentId: IsNull() } });
      if (!fb) fb = await repo.save(repo.create({ lessonId, studentId: null, text: '', skillIds: [], media: [], authorId: actor.id }));
      if (fb.media.length >= 20) throw new BadRequestException('Не больше 20 файлов на урок');
      const id = randomUUID();
      let item: FeedbackMedia;
      if (isImage) {
        // phones send 4000px HEIC/JPEG: normalise to a 1600px WebP, strip EXIF (location)
        const buf = await sharp(file.path)
          .rotate()
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
        const key = `feedback/${lessonId}/${id}.webp`;
        await this.storage.put(key, buf, 'image/webp');
        item = { key, kind: 'image', name: file.originalname.slice(0, 120), size: buf.length };
      } else {
        const key = `feedback/${lessonId}/${id}${ext || '.mp4'}`;
        await this.storage.putFile(key, file.path, file.mimetype || 'video/mp4');
        item = { key, kind: 'video', name: file.originalname.slice(0, 120), size: file.size };
      }
      await repo.update(fb.id, { media: [...fb.media, item] });
      return this.mediaView(item);
    } finally {
      await unlink(file.path).catch(() => undefined);
    }
  }

  async removeMedia(actor: Actor, lessonId: string, key: string) {
    await this.assertFeedbackAccess(actor, lessonId);
    const repo = this.ds.getRepository(LessonFeedback);
    const fb = await repo.findOne({ where: { lessonId, studentId: IsNull() } });
    if (!fb || !fb.media.some((m) => m.key === key)) throw new NotFoundException('Файл не найден');
    await repo.update(fb.id, { media: fb.media.filter((m) => m.key !== key) });
    await this.storage.delete(key).catch(() => undefined);
    return { ok: true };
  }

  /** Signed URL (6 h) — feedback photos are shown to mentors, admins and the children's parents. */
  async mediaView(m: FeedbackMedia) {
    const token = await this.jwt.signAsync({ k: m.key }, { secret: this.mediaSecret, expiresIn: 6 * 3600 });
    return { ...m, url: `/api/feedback-media/${token}` };
  }

  async mediaByToken(token: string) {
    let key: string;
    try {
      key = (await this.jwt.verifyAsync<{ k: string }>(token, { secret: this.mediaSecret })).k;
    } catch {
      throw new ForbiddenException('Ссылка устарела — обновите страницу');
    }
    if (!key.startsWith('feedback/')) throw new ForbiddenException();
    return this.storage.getObject(key);
  }

  /** Lessons of a group with attendance summary (admin group page / mentor history). */
  async groupJournal(actor: Actor, groupId: string) {
    await this.access.assertGroup(actor, groupId);
    return this.ds.query(
      `SELECT l.id, l.starts_at AS "startsAt", l.status, l.program_number AS "programNumber", l.feedback_sent_at AS "feedbackSentAt",
              count(a.*) FILTER (WHERE a.status IN ('present','late'))::int AS present,
              count(a.*) FILTER (WHERE a.status = 'absent')::int AS absent,
              count(a.*) FILTER (WHERE a.status = 'excused')::int AS excused
         FROM lessons l LEFT JOIN attendance a ON a.lesson_id = l.id
        WHERE l.group_id = $1 AND l.deleted_at IS NULL AND l.starts_at < now() + interval '1 day'
        GROUP BY l.id ORDER BY l.starts_at DESC LIMIT 60`,
      [groupId],
    );
  }
}
