import {
  Branch,
  Course,
  Group,
  GroupEnrollment,
  GroupStatus,
  Lesson,
  LessonStatus,
  ParentStudent,
  Relation,
  Student,
  StudentStatus,
} from '../../center/center.entities';
import { addDays, isoWeekday, zonedToUtc } from '../../common/time';
import { Setting } from '../../settings/setting.entity';
import type { PartnerShare } from '../../settings/settings.defaults';
import { Role, User, UserStatus } from '../../users/user.entity';
import { CENTER_BRANCHES, CENTER_PARTNERS } from '../center-data';
import { BOY_NAMES, FATHER_NAMES, femaleSurname, GIRL_NAMES, MOTHER_NAMES, SCHOOLS, SURNAMES } from './names';
import type { SeedContext } from './seed-context';

export const DEMO_PHONES = {
  admin: '+77010000001',
  mentor: '+77020000001',
  parent: '+77030000001',
};

const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** Users: the 5 real administrators (demo phones), 4 mentors, 35 parents (a few still invited, without password). */
export async function seedUsers(ctx: SeedContext, passwordHash: string) {
  const repo = ctx.ds.getRepository(User);
  const mk = (role: Role, fullName: string, phone: string, active = true, email: string | null = null) =>
    repo.create({
      role,
      fullName,
      phone,
      email,
      status: active ? UserStatus.ACTIVE : UserStatus.INVITED,
      passwordHash: active ? passwordHash : null,
      consentAt: active ? new Date() : null,
      lastLoginAt: active ? new Date(Date.now() - ctx.r.int(1, 72) * 3600_000) : null,
    });

  const adminPartners = CENTER_PARTNERS.filter((p) => p.admin);
  for (let i = 0; i < adminPartners.length; i++) {
    const { fullName, position } = adminPartners[i];
    const phone = `+7701000000${i + 1}`;
    const existing = await repo.findOne({ where: { phone } });
    // an admin created by BOOTSTRAP_ADMIN_* keeps its password, but gets the real name
    const admin = existing ? Object.assign(existing, { fullName, position }) : mk(Role.ADMIN, fullName, phone, true, `admin${i + 1}@s7.demo`);
    admin.position = position;
    ctx.admins.push(await repo.save(admin));
  }
  // shares of the net profit, linked to the admin accounts by name
  const shares: PartnerShare[] = CENTER_PARTNERS.map((p) => ({
    name: p.fullName,
    userId: ctx.admins.find((a) => a.fullName === p.fullName)?.id ?? null,
    percent: p.percent,
  }));
  await ctx.ds.getRepository(Setting).save({ key: 'partners.shares', value: shares, updatedById: null });
  const mentorNames = ['Даурен Касымов', 'Алия Нурланова', 'Сергей Петров', 'Тимур Ахметов'];
  ctx.mentors = await repo.save(mentorNames.map((n, i) => mk(Role.MENTOR, n, `+7702000000${i + 1}`, true, `mentor${i + 1}@s7.demo`)));

  const parents: User[] = [];
  for (let i = 0; i < 35; i++) {
    const mother = i % 3 !== 2;
    const surname = SURNAMES[i % SURNAMES.length];
    const name = mother ? `${MOTHER_NAMES[i % MOTHER_NAMES.length]} ${femaleSurname(surname)}` : `${FATHER_NAMES[i % FATHER_NAMES.length]} ${surname}`;
    // every 7th parent has not accepted the invitation yet
    parents.push(mk(Role.PARENT, name, `+770300000${pad(i + 1, 2)}`, i === 0 || i % 7 !== 6));
  }
  ctx.parents = await repo.save(parents);
}

/** The 4 real branches, 3 courses, 6 groups spread over the branches, with a weekly schedule. */
export async function seedCenter(ctx: SeedContext) {
  const branches = await ctx.ds.getRepository(Branch).save(CENTER_BRANCHES.map((b) => ({ name: b.name, address: b.address, phone: null, isActive: true })));
  // which branch each group (in the order of `defs`) meets in
  const groupBranch = [0, 1, 0, 2, 1, 3];
  ctx.courses = await ctx.ds.getRepository(Course).save([
    {
      name: 'LEGO A',
      direction: 'LEGO',
      level: 'Начальный',
      description: 'Первые механизмы и программирование блоками',
      ageFrom: 6,
      ageTo: 8,
      color: '#1E9BE6',
      isActive: true,
    },
    {
      name: 'LEGO B',
      direction: 'LEGO',
      level: 'Продолжающий',
      description: 'SPIKE Prime: датчики, алгоритмы, соревнования',
      ageFrom: 9,
      ageTo: 11,
      color: '#8B5CF6',
      isActive: true,
    },
    {
      name: 'Arduino',
      direction: 'Электроника',
      level: 'Базовый',
      description: 'Схемы, датчики и код на C++',
      ageFrom: 11,
      ageTo: 16,
      color: '#F59E0B',
      isActive: true,
    },
  ]);
  const [a, b, ard] = ctx.courses;
  const [m1, m2, m3, m4] = ctx.mentors;
  const start = addDays(ctx.today, -63);
  const defs: [string, Course, User, { weekday: number; startTime: string; durationMin: number }[], string][] = [
    [
      'LEGO A · Вт/Чт 15:00',
      a,
      m1,
      [
        { weekday: 2, startTime: '15:00', durationMin: 60 },
        { weekday: 4, startTime: '15:00', durationMin: 60 },
      ],
      '1',
    ],
    ['LEGO A · Сб 10:00', a, m2, [{ weekday: 6, startTime: '10:00', durationMin: 90 }], '1'],
    [
      'LEGO B · Пн/Ср 16:30',
      b,
      m1,
      [
        { weekday: 1, startTime: '16:30', durationMin: 90 },
        { weekday: 3, startTime: '16:30', durationMin: 90 },
      ],
      '2',
    ],
    [
      'LEGO B · Вт/Пт 17:00',
      b,
      m3,
      [
        { weekday: 2, startTime: '17:00', durationMin: 90 },
        { weekday: 5, startTime: '17:00', durationMin: 90 },
      ],
      '2',
    ],
    [
      'Arduino · Пн/Чт 18:00',
      ard,
      m3,
      [
        { weekday: 1, startTime: '18:00', durationMin: 90 },
        { weekday: 4, startTime: '18:00', durationMin: 90 },
      ],
      '3',
    ],
    ['Arduino · Сб 12:00', ard, m4, [{ weekday: 6, startTime: '12:00', durationMin: 120 }], '3'],
  ];
  ctx.groups = await ctx.ds.getRepository(Group).save(
    defs.map(([name, course, mentor, schedule, room], i) => ({
      name,
      courseId: course.id,
      branchId: branches[groupBranch[i]].id,
      mentorId: mentor.id,
      schedule,
      room,
      capacity: 10,
      status: GroupStatus.ACTIVE,
      startDate: start,
      programStartNumber: 1,
    })),
  );
}

/** 40 children; the first 5 parents have two children; each child is in one group. */
export async function seedStudents(ctx: SeedContext) {
  const { r } = ctx;
  const sRepo = ctx.ds.getRepository(Student);
  const ages: Record<string, [number, number]> = {
    'LEGO A': [6, 8],
    'LEGO B': [9, 11],
    Arduino: [11, 15],
  };
  const groupOrder = [0, 1, 2, 3, 4, 5];
  const thisYear = Number(ctx.today.slice(0, 4));

  for (let i = 0; i < 40; i++) {
    const parentIdx = i < 35 ? i : i - 35; // children 35..39 are siblings of children 0..4
    const parent = ctx.parents[parentIdx];
    const familySurname = SURNAMES[parentIdx % SURNAMES.length];
    const girl = r.chance(0.4);
    const group = ctx.groups[groupOrder[i % 6]];
    const course = ctx.courses.find((c) => c.id === group.courseId)!;
    const [minAge, maxAge] = ages[course.name];
    const birthYear = thisYear - r.int(minAge, maxAge);
    const status = i % 13 === 12 ? StudentStatus.TRIAL : StudentStatus.ACTIVE;
    const student = await sRepo.save({
      fullName: `${girl ? r.pick(GIRL_NAMES) : r.pick(BOY_NAMES)} ${girl ? femaleSurname(familySurname) : familySurname}`,
      birthDate: `${birthYear}-${pad(r.int(1, 12), 2)}-${pad(r.int(1, 28), 2)}`,
      school: r.pick(SCHOOLS),
      notes: i === 3 ? 'Аллергия на латекс. Забирает бабушка.' : i === 8 ? 'Очень любит соревнования, готовим к FLL.' : null,
      status,
    });
    ctx.students.push(student);
    ctx.primaryParent.set(student.id, parent.id);
    const motherFirst = parentIdx % 3 !== 2;
    await ctx.ds.getRepository(ParentStudent).save({
      parentId: parent.id,
      studentId: student.id,
      relation: motherFirst ? Relation.MOTHER : Relation.FATHER,
      isPrimary: true,
    });
    const joined = status === StudentStatus.TRIAL ? addDays(ctx.today, -r.int(0, 6)) : i % 9 === 4 ? addDays(ctx.today, -r.int(14, 30)) : group.startDate!;
    await ctx.ds.getRepository(GroupEnrollment).save({ groupId: group.id, studentId: student.id, startDate: joined });
  }
}

/** Lesson calendar: from group start to +4 months; past ones are done, one holiday is cancelled, one substitution ahead. */
export async function seedLessons(ctx: SeedContext) {
  const now = Date.now();
  const repo = ctx.ds.getRepository(Lesson);
  const holiday = addDays(ctx.today, -20);
  for (const g of ctx.groups) {
    const rows: Partial<Lesson>[] = [];
    for (let d = g.startDate!; d <= addDays(ctx.today, 120); d = addDays(d, 1)) {
      for (const slot of g.schedule.filter((s) => s.weekday === isoWeekday(d))) {
        const startsAt = zonedToUtc(d, slot.startTime);
        const past = startsAt.getTime() + slot.durationMin * 60000 < now;
        const isHoliday = d >= holiday && d < addDays(holiday, 2);
        rows.push({
          groupId: g.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + slot.durationMin * 60000),
          mentorId: g.mentorId,
          room: g.room,
          status: isHoliday ? LessonStatus.CANCELLED : past ? LessonStatus.DONE : LessonStatus.PLANNED,
          cancelReason: isHoliday ? 'Праздничный день' : null,
          cancelledByCenter: isHoliday,
        });
      }
    }
    await repo.insert(rows);
    await ctx.ds.query(
      `WITH ordered AS (
         SELECT id, row_number() OVER (ORDER BY starts_at) AS rn FROM lessons
          WHERE group_id = $1 AND deleted_at IS NULL AND status <> 'cancelled')
       UPDATE lessons SET program_number = ordered.rn FROM ordered WHERE lessons.id = ordered.id`,
      [g.id],
    );
  }
  // a substitution next week: mentor 4 covers the first LEGO A group once
  const next = await repo
    .createQueryBuilder('l')
    .where("l.group_id = :g AND l.status = :s AND l.starts_at > now() + interval '5 days'", { g: ctx.groups[0].id, s: LessonStatus.PLANNED })
    .orderBy('l.starts_at', 'ASC')
    .getOne();
  if (next) await repo.update(next.id, { mentorId: ctx.mentors[3].id });
}
