import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccessService } from '../access/access.service';
import { FeedbackMedia } from '../classwork/classwork.entities';
import { ClassworkService } from '../classwork/classwork.service';
import { Actor } from '../common/actor';
import { Role } from '../users/user.entity';

interface FeedRow {
  id: string;
  startsAt: Date;
  endsAt: Date;
  status: 'planned' | 'done' | 'cancelled';
  programNumber: number | null;
  feedbackSentAt: Date | null;
  cancelReason: string | null;
  groupName: string;
  courseName: string;
  courseColor: string;
  mentorName: string | null;
  topic: string | null;
  goals: string | null;
  parentSummary: string | null;
  homework: string | null;
  attendance: 'present' | 'absent' | 'excused' | 'late' | null;
  attendanceComment: string | null;
  groupText: string | null;
  groupSkills: string[] | null;
  groupMedia: FeedbackMedia[] | null;
  noteText: string | null;
  noteSkills: string[] | null;
  rating: number | null;
}

const LOCAL_DATE = `(l.starts_at AT TIME ZONE 'Asia/Almaty')::date`;

/**
 * Parent cabinet (spec 5.3): the child first, then the lesson feed and progress.
 * Every method checks parent ↔ child; admins may open any child (preview "as parent").
 * Feedback content is visible only after the mentor pressed "send"; slides are never exposed.
 */
@Injectable()
export class ParentService {
  constructor(
    private readonly ds: DataSource,
    private readonly access: AccessService,
    private readonly classwork: ClassworkService,
  ) {}

  /** Parents: own children. Mentors (student card): only own students, and only where `allowMentor`. */
  private async assertChild(actor: Actor, studentId: string, allowMentor = false) {
    if (actor.role === Role.MENTOR && !allowMentor) throw new ForbiddenException();
    await this.access.assertStudent(actor, studentId);
  }

  async children(actor: Actor) {
    const ids = await this.access.parentStudentIds(actor.id);
    if (!ids.length) return [];
    const rows: {
      id: string;
      fullName: string;
      birthDate: string | null;
      status: string;
      school: string | null;
      groups: {
        id: string;
        name: string;
        room: string | null;
        schedule: { weekday: number; startTime: string; durationMin: number }[];
        courseName: string;
        courseColor: string;
        branchName: string | null;
        branchAddress: string | null;
        mentorId: string | null;
        mentorName: string | null;
      }[];
    }[] = await this.ds.query(
      `SELECT s.id, s.full_name AS "fullName", s.birth_date::text AS "birthDate", s.status, s.school,
              COALESCE(json_agg(json_build_object(
                'id', g.id, 'name', g.name, 'room', g.room, 'schedule', g.schedule,
                'courseName', c.name, 'courseColor', c.color, 'branchName', b.name, 'branchAddress', b.address,
                'mentorId', m.id, 'mentorName', m.full_name) ORDER BY e.start_date) FILTER (WHERE g.id IS NOT NULL), '[]') AS groups
         FROM students s
         LEFT JOIN group_enrollments e ON e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL
         LEFT JOIN groups g ON g.id = e.group_id AND g.deleted_at IS NULL
         LEFT JOIN courses c ON c.id = g.course_id
         LEFT JOIN branches b ON b.id = g.branch_id
         LEFT JOIN users m ON m.id = g.mentor_id
        WHERE s.id = ANY($1) AND s.deleted_at IS NULL
        GROUP BY s.id ORDER BY s.birth_date NULLS LAST, s.full_name`,
      [ids],
    );
    const stats: { studentId: string; marked: number; present: number; attended: number }[] = await this.ds.query(
      `SELECT a.student_id AS "studentId", count(*)::int AS marked,
              count(*) FILTER (WHERE a.status IN ('present','late') AND l.starts_at > now() - interval '90 days')::int AS present,
              count(*) FILTER (WHERE a.status IN ('present','late'))::int AS attended
         FROM attendance a JOIN lessons l ON l.id = a.lesson_id AND l.deleted_at IS NULL
        WHERE a.student_id = ANY($1) GROUP BY a.student_id`,
      [ids],
    );
    const recent: { studentId: string; marked: number }[] = await this.ds.query(
      `SELECT a.student_id AS "studentId", count(*)::int AS marked
         FROM attendance a JOIN lessons l ON l.id = a.lesson_id AND l.deleted_at IS NULL
        WHERE a.student_id = ANY($1) AND l.starts_at > now() - interval '90 days' GROUP BY a.student_id`,
      [ids],
    );
    const next: { studentId: string; id: string; startsAt: Date; endsAt: Date; groupName: string; room: string | null }[] = await this.ds.query(
      `SELECT DISTINCT ON (e.student_id) e.student_id AS "studentId", l.id, l.starts_at AS "startsAt", l.ends_at AS "endsAt", g.name AS "groupName", l.room
         FROM group_enrollments e JOIN lessons l ON l.group_id = e.group_id AND l.deleted_at IS NULL AND l.status = 'planned' AND l.ends_at > now()
         JOIN groups g ON g.id = l.group_id
        WHERE e.student_id = ANY($1) AND e.end_date IS NULL AND e.deleted_at IS NULL
        ORDER BY e.student_id, l.starts_at`,
      [ids],
    );
    const unread: { studentId: string; n: number }[] = await this.ds.query(
      `SELECT (data->>'studentId')::uuid AS "studentId", count(*)::int AS n FROM notifications
        WHERE user_id = $1 AND read_at IS NULL AND type = 'feedback.sent' AND data ? 'studentId' GROUP BY 1`,
      [actor.id],
    );
    return rows.map((r) => {
      const s = stats.find((x) => x.studentId === r.id);
      const rec = recent.find((x) => x.studentId === r.id)?.marked ?? 0;
      return {
        ...r,
        attendancePct: rec ? Math.round(((s?.present ?? 0) / rec) * 100) : null,
        lessonsAttended: s?.attended ?? 0,
        nextLesson: next.find((x) => x.studentId === r.id) ?? null,
        unreadFeedback: unread.find((x) => x.studentId === r.id)?.n ?? 0,
      };
    });
  }

  private feedQuery(where: string) {
    return `
      SELECT l.id, l.starts_at AS "startsAt", l.ends_at AS "endsAt", l.status, l.program_number AS "programNumber",
             l.feedback_sent_at AS "feedbackSentAt", l.cancel_reason AS "cancelReason",
             g.name AS "groupName", c.name AS "courseName", c.color AS "courseColor", mu.full_name AS "mentorName",
             ml.topic, ml.goals, ml.parent_summary AS "parentSummary", ml.homework,
             a.status AS attendance, a.comment AS "attendanceComment",
             gf.text AS "groupText", gf.skill_ids AS "groupSkills", gf.media AS "groupMedia",
             sf.text AS "noteText", sf.skill_ids AS "noteSkills", sf.rating
        FROM lessons l
        JOIN group_enrollments e ON e.group_id = l.group_id AND e.student_id = $1 AND e.deleted_at IS NULL
             AND ${LOCAL_DATE} >= e.start_date AND (e.end_date IS NULL OR ${LOCAL_DATE} <= e.end_date)
        JOIN groups g ON g.id = l.group_id
        JOIN courses c ON c.id = g.course_id
        LEFT JOIN users mu ON mu.id = COALESCE(l.mentor_id, g.mentor_id)
        LEFT JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = l.program_number AND ml.deleted_at IS NULL
        LEFT JOIN attendance a ON a.lesson_id = l.id AND a.student_id = $1
        LEFT JOIN lesson_feedback gf ON gf.lesson_id = l.id AND gf.student_id IS NULL AND gf.deleted_at IS NULL AND l.feedback_sent_at IS NOT NULL
        LEFT JOIN lesson_feedback sf ON sf.lesson_id = l.id AND sf.student_id = $1 AND sf.deleted_at IS NULL AND l.feedback_sent_at IS NOT NULL
       WHERE l.deleted_at IS NULL AND l.starts_at < now() AND ${where}`;
  }

  private async present(rows: FeedRow[]) {
    const skillIds = [...new Set(rows.flatMap((r) => [...(r.groupSkills ?? []), ...(r.noteSkills ?? [])]))];
    const skills: { id: string; name: string }[] = skillIds.length ? await this.ds.query(`SELECT id, name FROM skills WHERE id = ANY($1)`, [skillIds]) : [];
    const name = new Map(skills.map((s) => [s.id, s.name]));
    return Promise.all(
      rows.map(async (r) => {
        const sent = !!r.feedbackSentAt;
        const absent = r.attendance === 'absent' || r.attendance === 'excused';
        // a child who missed the lesson did not master its skills — show only the personal ones
        const skillSet = new Set([...(absent ? [] : (r.groupSkills ?? [])), ...(r.noteSkills ?? [])]);
        return {
          id: r.id,
          startsAt: r.startsAt,
          endsAt: r.endsAt,
          status: r.status,
          cancelReason: r.cancelReason,
          programNumber: r.programNumber,
          groupName: r.groupName,
          courseName: r.courseName,
          courseColor: r.courseColor,
          mentorName: r.mentorName,
          topic: r.status === 'cancelled' ? null : r.topic,
          goals: r.status === 'cancelled' ? null : r.goals,
          parentSummary: r.status === 'cancelled' ? null : r.parentSummary,
          homework: r.status === 'cancelled' ? null : r.homework,
          attendance: r.attendance,
          attendanceComment: r.attendanceComment,
          feedback: sent
            ? {
                sentAt: r.feedbackSentAt,
                text: r.groupText ?? '',
                note: r.noteText ? { text: r.noteText, rating: r.rating } : null,
                skills: [...skillSet].filter((id) => name.has(id)).map((id) => ({ id, name: name.get(id)! })),
                media: await Promise.all((r.groupMedia ?? []).map((m) => this.classwork.mediaView(m))),
              }
            : null,
        };
      }),
    );
  }

  /** Lessons of the child, newest first. Cursor = startsAt of the last item. */
  async feed(actor: Actor, studentId: string, before?: string, limit = 12) {
    await this.assertChild(actor, studentId, true);
    const take = Math.min(Math.max(limit, 1), 30);
    const rows: FeedRow[] = await this.ds.query(
      `${this.feedQuery(`($2::timestamptz IS NULL OR l.starts_at < $2) AND (l.status <> 'planned' OR a.id IS NOT NULL)`)}
       ORDER BY l.starts_at DESC LIMIT $3`,
      [studentId, before ?? null, take + 1],
    );
    const items = await this.present(rows.slice(0, take));
    return { items, nextCursor: rows.length > take ? items[items.length - 1].startsAt : null };
  }

  /** One lesson (deep link from a notification). Opening it marks matching notifications as read. */
  async lesson(actor: Actor, studentId: string, lessonId: string) {
    await this.assertChild(actor, studentId);
    const rows: FeedRow[] = await this.ds.query(this.feedQuery(`l.id = $2`), [studentId, lessonId]);
    if (!rows.length) throw new NotFoundException('Занятие не найдено');
    await this.ds.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND link LIKE $2`, [actor.id, `%lesson=${lessonId}%`]);
    return (await this.present(rows))[0];
  }

  /** Mastered skills, program map and monthly attendance. */
  async progress(actor: Actor, studentId: string) {
    await this.assertChild(actor, studentId, true);
    const skillRows: { id: string; name: string; direction: string | null; times: number; firstAt: Date; lastAt: Date }[] = await this.ds.query(
      `WITH earned AS (
         SELECT unnest(gf.skill_ids) AS skill_id, l.starts_at
           FROM lessons l
           JOIN attendance a ON a.lesson_id = l.id AND a.student_id = $1 AND a.status IN ('present','late')
           JOIN lesson_feedback gf ON gf.lesson_id = l.id AND gf.student_id IS NULL AND gf.deleted_at IS NULL
          WHERE l.deleted_at IS NULL AND l.feedback_sent_at IS NOT NULL
         UNION ALL
         SELECT unnest(sf.skill_ids), l.starts_at
           FROM lessons l JOIN lesson_feedback sf ON sf.lesson_id = l.id AND sf.student_id = $1 AND sf.deleted_at IS NULL
          WHERE l.deleted_at IS NULL AND l.feedback_sent_at IS NOT NULL)
       SELECT s.id, s.name, s.direction, count(*)::int AS times, min(e.starts_at) AS "firstAt", max(e.starts_at) AS "lastAt"
         FROM earned e JOIN skills s ON s.id = e.skill_id AND s.deleted_at IS NULL
        GROUP BY s.id ORDER BY times DESC, s.name`,
      [studentId],
    );

    const groups: { groupId: string; groupName: string; courseColor: string; programId: string | null; programName: string | null; startNumber: number }[] =
      await this.ds.query(
        `SELECT g.id AS "groupId", g.name AS "groupName", c.color AS "courseColor", p.id AS "programId", p.name AS "programName",
                g.program_start_number AS "startNumber"
           FROM group_enrollments e JOIN groups g ON g.id = e.group_id JOIN courses c ON c.id = g.course_id
           LEFT JOIN programs p ON p.id = g.program_id AND p.deleted_at IS NULL
          WHERE e.student_id = $1 AND e.end_date IS NULL AND e.deleted_at IS NULL AND g.deleted_at IS NULL
          ORDER BY e.start_date`,
        [studentId],
      );
    const programs = await Promise.all(
      groups.map(async (g) => {
        if (!g.programId) return { ...g, lessons: [], totalSkills: 0 };
        const lessons: { number: number; topic: string; skillIds: string[] }[] = await this.ds.query(
          `SELECT number, topic, skill_ids AS "skillIds" FROM methodology_lessons WHERE program_id = $1 AND deleted_at IS NULL ORDER BY number`,
          [g.programId],
        );
        const held: { number: number; status: string; startsAt: Date; attendance: string | null }[] = await this.ds.query(
          `SELECT DISTINCT ON (l.program_number) l.program_number AS number, l.status, l.starts_at AS "startsAt", a.status AS attendance
             FROM lessons l LEFT JOIN attendance a ON a.lesson_id = l.id AND a.student_id = $2
            WHERE l.group_id = $1 AND l.deleted_at IS NULL AND l.program_number IS NOT NULL
            ORDER BY l.program_number, l.starts_at`,
          [g.groupId, studentId],
        );
        const byNumber = new Map(held.map((h) => [h.number, h]));
        const now = Date.now();
        return {
          ...g,
          totalSkills: new Set(lessons.flatMap((l) => l.skillIds)).size,
          lessons: lessons.map((l) => {
            const h = byNumber.get(l.number);
            const state = !h
              ? 'later'
              : h.attendance === 'present' || h.attendance === 'late'
                ? 'done'
                : h.attendance === 'absent' || h.attendance === 'excused'
                  ? 'missed'
                  : new Date(h.startsAt).getTime() > now
                    ? 'planned'
                    : 'unmarked';
            return { number: l.number, topic: l.topic, state, date: h?.startsAt ?? null };
          }),
        };
      }),
    );

    const months: { month: string; present: number; late: number; absent: number; excused: number }[] = await this.ds.query(
      `SELECT to_char(date_trunc('month', l.starts_at AT TIME ZONE 'Asia/Almaty'), 'YYYY-MM') AS month,
              count(*) FILTER (WHERE a.status = 'present')::int AS present, count(*) FILTER (WHERE a.status = 'late')::int AS late,
              count(*) FILTER (WHERE a.status = 'absent')::int AS absent, count(*) FILTER (WHERE a.status = 'excused')::int AS excused
         FROM attendance a JOIN lessons l ON l.id = a.lesson_id AND l.deleted_at IS NULL
        WHERE a.student_id = $1 AND l.starts_at > date_trunc('month', now()) - interval '5 months'
        GROUP BY 1 ORDER BY 1`,
      [studentId],
    );
    const totals = months.reduce((t, m) => ({ attended: t.attended + m.present + m.late, marked: t.marked + m.present + m.late + m.absent + m.excused }), {
      attended: 0,
      marked: 0,
    });
    const [{ notes }] = await this.ds.query(
      `SELECT count(*)::int AS notes FROM lesson_feedback f JOIN lessons l ON l.id = f.lesson_id
        WHERE f.student_id = $1 AND f.deleted_at IS NULL AND l.feedback_sent_at IS NOT NULL AND f.text <> ''`,
      [studentId],
    );
    return {
      skills: skillRows,
      programs,
      months,
      summary: {
        attendancePct: totals.marked ? Math.round((totals.attended / totals.marked) * 100) : null,
        lessonsAttended: totals.attended,
        skills: skillRows.length,
        notes,
      },
    };
  }
}
