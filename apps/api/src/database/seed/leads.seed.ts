import { Lead, LeadStatus } from '../../leads/lead.entity';
import { BOY_NAMES, femaleSurname, GIRL_NAMES, MOTHER_NAMES, SURNAMES } from './names';
import type { SeedContext } from './seed-context';

const SOURCES = ['Instagram', 'Сайт', 'Звонок', 'Рекомендация', '2ГИС', 'Регистрация в приложении'];
const PLAN: { status: LeadStatus; daysAgo: number; comment?: string; reject?: string }[] = [
  { status: LeadStatus.NEW, daysAgo: 0, comment: 'Оставили заявку в директе, просят перезвонить после 18:00' },
  { status: LeadStatus.NEW, daysAgo: 1 },
  { status: LeadStatus.NEW, daysAgo: 1, comment: 'Интересует Arduino для сына-подростка' },
  { status: LeadStatus.NEW, daysAgo: 3 },
  { status: LeadStatus.CONTACTED, daysAgo: 4, comment: 'Подумают до выходных' },
  { status: LeadStatus.CONTACTED, daysAgo: 6, comment: 'Спрашивали про скидку для двоих детей' },
  { status: LeadStatus.CONTACTED, daysAgo: 9 },
  { status: LeadStatus.TRIAL, daysAgo: 5, comment: 'Пробное в субботу' },
  { status: LeadStatus.TRIAL, daysAgo: 8 },
  { status: LeadStatus.TRIAL, daysAgo: 11, comment: 'Ребёнку понравилось, ждём решения' },
  { status: LeadStatus.CONTRACT, daysAgo: 18 },
  { status: LeadStatus.CONTRACT, daysAgo: 25 },
  { status: LeadStatus.CONTRACT, daysAgo: 33 },
  { status: LeadStatus.REJECTED, daysAgo: 14, reject: 'Далеко ездить' },
  { status: LeadStatus.REJECTED, daysAgo: 27, reject: 'Не подошло расписание' },
];

/** 15 enquiries spread over the funnel; trial ones are booked on upcoming lessons. */
export async function seedLeads(ctx: SeedContext) {
  const { ds, r } = ctx;
  const upcoming: { id: string; groupId: string }[] = await ds.query(
    `SELECT DISTINCT ON (group_id) id, group_id AS "groupId" FROM lessons WHERE status = 'planned' AND starts_at > now() ORDER BY group_id, starts_at`,
  );
  const rows: Partial<Lead>[] = PLAN.map((p, i) => {
    const surname = r.pick(SURNAMES);
    const girl = r.chance(0.4);
    const course = ctx.courses[i % ctx.courses.length];
    const created = new Date(Date.now() - p.daysAgo * 86_400_000 - r.int(1, 10) * 3_600_000);
    const trial = p.status === LeadStatus.TRIAL ? upcoming[i % upcoming.length] : null;
    // won enquiries point at the children who joined mid-term in the demo
    const won = p.status === LeadStatus.CONTRACT ? ctx.students[4 + 9 * (i - 10)] : undefined;
    return {
      name: `${r.pick(MOTHER_NAMES)} ${femaleSurname(surname)}`,
      phone: `+7705${String(1_000_000 + i * 7919).slice(0, 7)}`,
      childName: `${girl ? r.pick(GIRL_NAMES) : r.pick(BOY_NAMES)} ${girl ? femaleSurname(surname) : surname}`,
      childAge: course.ageFrom && course.ageTo ? r.int(course.ageFrom, course.ageTo) : r.int(7, 12),
      source: r.pick(SOURCES),
      status: p.status,
      courseId: course.id,
      responsibleId: ctx.admins[i % ctx.admins.length].id,
      comment: p.comment ?? null,
      rejectReason: p.reject ?? null,
      trialLessonId: trial?.id ?? null,
      studentId: won?.id ?? null,
      userId: won ? (ctx.primaryParent.get(won.id) ?? null) : null,
      statusChangedAt: new Date(created.getTime() + (p.status === LeadStatus.NEW ? 0 : r.int(1, 3) * 86_400_000)),
      createdAt: created,
    };
  });
  await ds.getRepository(Lead).insert(rows);
}
