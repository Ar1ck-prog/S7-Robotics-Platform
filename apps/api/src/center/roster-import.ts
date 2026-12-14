import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AuditLog } from '../audit/audit-log.entity';
import { zonedToUtc } from '../common/time';
import { Attendance, AttendanceStatus } from '../classwork/classwork.entities';
import { Role, User } from '../users/user.entity';
import { Branch, Course, Group, GroupEnrollment, GroupStatus, Lesson, LessonStatus, Student, StudentStatus } from './center.entities';
import { renumberLessons } from './lessons.service';

/**
 * Who is in which group, and past attendance, as the centre keeps it on paper or in a sheet.
 * Names are first names as they are written in the CRM; a name that is not there yet becomes a new child.
 */
export interface RosterFile {
  /** branch name, as in «Филиалы» */
  branch: string;
  groups: RosterGroup[];
}

export interface RosterGroup {
  name: string;
  /** course name or level, as in «Курсы» */
  course: string;
  /** mentor's first name; empty — no mentor yet */
  mentor?: string;
  /** the day the children joined; attendance before it is impossible */
  since: string;
  capacity?: number;
  students: (string | { name: string; since?: string; status?: 'active' | 'trial' })[];
  lessons?: RosterLesson[];
}

export interface RosterLesson {
  date: string;
  /** HH:MM, Almaty time */
  time: string;
  durationMin?: number;
  present?: string[];
  absent?: string[];
}

export interface RosterReport {
  createdGroups: string[];
  createdStudents: string[];
  enrolled: string[];
  createdLessons: number;
  marks: number;
  skipped: string[];
  warnings: string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const key = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');

/** Throws on a malformed file before anything is written. */
export function validateRoster(f: RosterFile) {
  if (!f.branch?.trim()) throw new Error('branch: укажите филиал');
  if (!Array.isArray(f.groups) || !f.groups.length) throw new Error('groups: пусто');
  for (const g of f.groups) {
    const where = `группа «${g.name}»`;
    if (!g.name?.trim() || !g.course?.trim()) throw new Error(`${where}: нужны name и course`);
    if (!DAY.test(g.since)) throw new Error(`${where}: since — YYYY-MM-DD`);
    const names = new Set(g.students.map((s) => key(typeof s === 'string' ? s : s.name)));
    if (names.size !== g.students.length) throw new Error(`${where}: имя повторяется`);
    for (const s of g.students) if (typeof s !== 'string' && s.since && !DAY.test(s.since)) throw new Error(`${where}: since ученика — YYYY-MM-DD`);
    for (const l of g.lessons ?? []) {
      if (!DAY.test(l.date) || !TIME.test(l.time)) throw new Error(`${where}: урок ${l.date} ${l.time} — дата YYYY-MM-DD и время HH:MM`);
      for (const n of [...(l.present ?? []), ...(l.absent ?? [])])
        if (!names.has(key(n))) throw new Error(`${where}, ${l.date}: «${n}» нет в списке группы`);
      const both = (l.present ?? []).filter((n) => (l.absent ?? []).some((a) => key(a) === key(n)));
      if (both.length) throw new Error(`${where}, ${l.date}: ${both.join(', ')} и был, и не был`);
    }
  }
}

/**
 * Applies the roster: creates missing groups and children, enrolls them, creates the listed lessons and writes the marks.
 * Safe to run again: existing groups, enrollments and lessons are reused, marks are overwritten with the file.
 * Parents are not notified about these historical marks.
 */
export async function importRoster(ds: DataSource, f: RosterFile, o: { dryRun?: boolean; actorName?: string } = {}): Promise<RosterReport> {
  validateRoster(f);
  const report: RosterReport = { createdGroups: [], createdStudents: [], enrolled: [], createdLessons: 0, marks: 0, skipped: [], warnings: [] };
  const actorName = o.actorName ?? 'db:import-roster';
  try {
    await ds.transaction(async (m) => {
      await run(m, f, report, actorName);
      if (o.dryRun) throw new DryRun();
    });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }
  return report;
}

class DryRun extends Error {}

async function run(m: EntityManager, f: RosterFile, report: RosterReport, actorName: string) {
  const branches = await m.find(Branch, { where: { isActive: true } });
  const branch = branches.find((b) => key(b.name) === key(f.branch));
  if (!branch) throw new Error(`Нет активного филиала «${f.branch}»: ${branches.map((b) => b.name).join(', ')}`);
  const courses = await m.find(Course);
  const mentors = await m.find(User, { where: { role: Role.MENTOR } });
  const audit = (action: string, entityType: string, entityId: string, data: object) =>
    m.insert(AuditLog, { actorId: null, actorName, action, entityType, entityId, data });

  // children of this branch by name; two cards with one name are ambiguous and never guessed
  const students = await m.find(Student, { where: { deletedAt: IsNull() } });
  const byName = new Map<string, Student[]>();
  for (const s of students.filter((s) => !s.branchId || s.branchId === branch.id)) byName.set(key(s.fullName), [...(byName.get(key(s.fullName)) ?? []), s]);

  for (const rg of f.groups) {
    const course = courses.find((c) => key(c.name) === key(rg.course) || (c.level && key(c.level) === key(rg.course)));
    if (!course) throw new Error(`Группа «${rg.name}»: нет курса «${rg.course}» (${courses.map((c) => c.name).join(', ')})`);
    let mentorId: string | null = null;
    if (rg.mentor?.trim()) {
      const found = mentors.filter((u) => key(u.fullName).startsWith(key(rg.mentor!)));
      if (found.length !== 1) throw new Error(`Группа «${rg.name}»: ментор «${rg.mentor}» — найдено ${found.length}`);
      mentorId = found[0].id;
    }

    let group = await m.findOne(Group, { where: { name: rg.name.trim(), branchId: branch.id } });
    if (!group) {
      group = await m.save(
        m.create(Group, {
          name: rg.name.trim(),
          courseId: course.id,
          branchId: branch.id,
          mentorId,
          programId: course.defaultProgramId,
          programStartNumber: 1,
          schedule: [],
          capacity: Math.max(rg.capacity ?? 12, rg.students.length),
          status: GroupStatus.ACTIVE,
        }),
      );
      report.createdGroups.push(group.name);
      await audit('group.create', 'group', group.id, { name: group.name, courseId: course.id, branchId: branch.id, mentorId });
    }

    const ids = new Map<string, string>();
    for (const entry of rg.students) {
      const name = (typeof entry === 'string' ? entry : entry.name).trim();
      const since = (typeof entry === 'string' ? undefined : entry.since) ?? rg.since;
      const status = typeof entry === 'string' || !entry.status ? StudentStatus.ACTIVE : (entry.status as StudentStatus);
      const same = byName.get(key(name)) ?? [];
      if (same.length > 1) {
        report.warnings.push(`${rg.name}: «${name}» — ${same.length} карточки с таким именем, пропущено; запишите вручную`);
        continue;
      }
      let student = same[0];
      if (!student) {
        student = await m.save(m.create(Student, { fullName: name, branchId: branch.id, status, notes: 'Добавлен по списку группы — добавьте родителя в карточке' }));
        byName.set(key(name), [student]);
        report.createdStudents.push(`${name} → ${group.name}`);
        await audit('student.create', 'student', student.id, { fullName: name, branchId: branch.id, source: 'roster' });
      } else if (!student.branchId) {
        await m.update(Student, student.id, { branchId: branch.id });
      }
      ids.set(key(name), student.id);

      const active = await m.findOne(GroupEnrollment, { where: { groupId: group.id, studentId: student.id, endDate: IsNull() } });
      if (active) {
        report.skipped.push(`${name} — уже в ${group.name}`);
        if (active.startDate > since) await m.update(GroupEnrollment, active.id, { startDate: since });
        continue;
      }
      await m.save(m.create(GroupEnrollment, { groupId: group.id, studentId: student.id, startDate: since }));
      report.enrolled.push(`${name} → ${group.name} с ${since}`);
      await audit('group.enroll', 'student', student.id, { groupId: group.id, startDate: since, source: 'roster' });
    }

    for (const rl of rg.lessons ?? []) {
      const startsAt = zonedToUtc(rl.date, rl.time);
      let lesson = await m.findOne(Lesson, { where: { groupId: group.id, startsAt } });
      if (!lesson) {
        const sameDay = await m.query(
          `SELECT 1 FROM lessons WHERE group_id = $1 AND deleted_at IS NULL AND status <> 'cancelled' AND (starts_at AT TIME ZONE 'Asia/Almaty')::date = $2::date`,
          [group.id, rl.date],
        );
        if (sameDay.length) report.warnings.push(`${group.name}, ${rl.date}: в этот день уже есть другое занятие — создано ещё одно в ${rl.time}`);
        lesson = await m.save(
          m.create(Lesson, {
            groupId: group.id,
            startsAt,
            endsAt: new Date(startsAt.getTime() + (rl.durationMin ?? 90) * 60_000),
            mentorId: group.mentorId,
            status: LessonStatus.PLANNED,
          }),
        );
        report.createdLessons++;
        await audit('lesson.create', 'lesson', lesson.id, { groupId: group.id, date: rl.date, startTime: rl.time, source: 'roster' });
      }
      const marks = [
        ...(rl.present ?? []).map((n) => [n, AttendanceStatus.PRESENT] as const),
        ...(rl.absent ?? []).map((n) => [n, AttendanceStatus.ABSENT] as const),
      ];
      const changes: { studentId: string; to: string }[] = [];
      for (const [n, st] of marks) {
        const studentId = ids.get(key(n));
        if (!studentId) continue; // skipped above as ambiguous
        await m
          .createQueryBuilder()
          .insert()
          .into(Attendance)
          .values({ lessonId: lesson.id, studentId, status: st, comment: null, markedById: null, markedAt: lesson.endsAt })
          .orUpdate(['status', 'marked_at'], ['lesson_id', 'student_id'])
          .execute();
        changes.push({ studentId, to: st });
      }
      report.marks += changes.length;
      if (changes.length) {
        if (lesson.status === LessonStatus.PLANNED && lesson.startsAt.getTime() <= Date.now()) await m.update(Lesson, lesson.id, { status: LessonStatus.DONE });
        await audit('attendance.mark', 'lesson', lesson.id, { changes, source: 'roster' });
      }
    }
    await renumberLessons(m, group.id);
  }
}
