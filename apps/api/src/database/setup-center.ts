/**
 * Sets up the real S7 Robotics centre in a (production) database. Safe to run again: nothing is duplicated.
 *   npm run db:center            (dev, ts-node)
 *   npm run db:center:prod       (built, node dist/...)
 *
 * 1. Creates the 4 branches from center-data.ts that do not exist yet (matched by name).
 * 2. Fills «Партнёры и доли» if it is still empty (--force overwrites it).
 * 3. Invites the administrators listed in center.local.json (gitignored — it holds phone numbers):
 *      { "admins": [ { "fullName": "Батырхан Амантай", "phone": "+7 701 ..." }, ... ] }
 *    An admin already there with the same name only gets the phone (and keeps the password).
 *    Others are created as «приглашён» without a password; then in Пользователи press «Пригласить снова»
 *    and send the link, or the person signs in by an SMS/Telegram code.
 *    Without the file the administrators from center-data.ts are created with placeholder numbers
 *    (+7 000 000 01 0N): run `npm run db:admin-links` and send each person their link — they enter
 *    their own phone, email and password there.
 * 4. Creates the courses (A · WeDo, B · SPIKE), their methodology programs (WeDo: empty lessons 1…96),
 *    the mentors (position «Ментор · <branch>») and the 6 groups from center-data.ts, matched by name. Mentor phones come from
 *    center.local.json «mentors»; without one a mentor gets a placeholder +7 000 000 00 0N (status «приглашён»)
 *    to be replaced in Пользователи. New groups go to the first branch with no schedule — set both in «Группы».
 *    Run `npm run db:clean-demo -- --yes` first to drop the demo data.
 */
import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { Branch, Course, Group, GroupStatus } from '../center/center.entities';
import { MethodologyLesson, Program } from '../methodology/methodology.entities';
import { normalizePhone, PLACEHOLDER_PHONE_PREFIX } from '../common/phone';
import { Setting } from '../settings/setting.entity';
import type { PartnerShare } from '../settings/settings.defaults';
import { Role, User, UserStatus } from '../users/user.entity';
import { CENTER_BRANCHES, CENTER_COURSES, CENTER_GROUPS, CENTER_MENTORS, CENTER_PARTNERS } from './center-data';
import { buildDataSourceOptions } from './data-source';

interface LocalFile {
  admins?: { fullName: string; phone: string; position?: string }[];
  mentors?: { fullName: string; phone: string }[];
}

async function main() {
  const force = process.argv.includes('--force');
  if (!CENTER_BRANCHES.length) throw new Error('Встроенный профиль центра удалён. Заполните подтверждённые данные через интерфейс администратора.');
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await ds.transaction(async (m) => {
      const branches = m.getRepository(Branch);
      for (const b of CENTER_BRANCHES) {
        if (await branches.findOne({ where: { name: b.name } })) continue;
        await branches.save({ name: b.name, address: b.address, phone: null, isActive: true });
        console.log(`[center] branch created: ${b.name}`);
      }

      const users = m.getRepository(User);
      const file = join(process.cwd(), 'center.local.json');
      const local: LocalFile = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
      if (!local.admins?.length) {
        console.log('[center] center.local.json not found — administrators get placeholder numbers, send them links: npm run db:admin-links');
        for (const [i, p] of CENTER_PARTNERS.filter((x) => x.admin).entries()) {
          if (await users.findOne({ where: { role: Role.ADMIN, fullName: p.fullName } })) continue;
          const phone = `${PLACEHOLDER_PHONE_PREFIX}010${i}`;
          if (await users.findOne({ where: { phone } })) continue;
          await users.save(users.create({ role: Role.ADMIN, fullName: p.fullName, position: p.position, phone, status: UserStatus.INVITED }));
          console.log(`[center] admin created (needs a link): ${p.fullName}`);
        }
      }
      for (const a of local.admins ?? []) {
        const phone = normalizePhone(a.phone);
        if (!phone) throw new Error(`bad phone for ${a.fullName}: ${a.phone}`);
        const position = a.position ?? CENTER_PARTNERS.find((p) => p.fullName === a.fullName)?.position ?? null;
        const existing = await users.findOne({ where: { phone } });
        // an admin already in the database under this name (e.g. from the demo seed) gets the real phone instead of a twin
        const sameName = existing ? null : await users.findOne({ where: { role: Role.ADMIN, fullName: a.fullName } });
        if (existing) {
          if (existing.role !== Role.ADMIN) throw new Error(`${phone} already belongs to a ${existing.role}, not an admin`);
          await users.save(Object.assign(existing, { fullName: a.fullName, position }));
          console.log(`[center] admin updated: ${a.fullName}`);
        } else if (sameName) {
          await users.save(Object.assign(sameName, { phone, position }));
          console.log(`[center] admin phone set: ${a.fullName} ${phone}`);
        } else {
          await users.save(users.create({ role: Role.ADMIN, fullName: a.fullName, position, phone, status: UserStatus.INVITED }));
          console.log(`[center] admin invited: ${a.fullName} ${phone}`);
        }
      }

      const settings = m.getRepository(Setting);
      const current = await settings.findOne({ where: { key: 'partners.shares' } });
      if (current && Array.isArray(current.value) && current.value.length && !force) {
        console.log('[center] partner shares already set — kept (use --force to overwrite)');
      } else {
        const admins = await users.find({ where: { role: Role.ADMIN } });
        const shares: PartnerShare[] = CENTER_PARTNERS.map((p) => ({
          name: p.fullName,
          userId: admins.find((u) => u.fullName === p.fullName)?.id ?? null,
          percent: p.percent,
        }));
        await settings.save({ key: 'partners.shares', value: shares, updatedById: null });
        console.log(`[center] partner shares set: ${shares.map((s) => `${s.name} ${s.percent}%`).join(', ')}`);
      }

      // 4. courses → programs → mentors → groups
      const courses = m.getRepository(Course);
      const programs = m.getRepository(Program);
      const lessons = m.getRepository(MethodologyLesson);
      const courseOf = new Map<string, Course>();
      const programOf = new Map<string, Program>();
      for (const c of CENTER_COURSES) {
        let course = await courses.findOne({ where: { name: c.name } });
        if (!course) {
          course = await courses.save(courses.create({ name: c.name, direction: c.direction, level: c.level, color: c.color, isActive: true }));
          console.log(`[center] course created: ${c.name}`);
        }
        let program = await programs.findOne({ where: { name: c.program } });
        if (!program) {
          program = await programs.save(programs.create({ name: c.program, courseId: course.id, isActive: true }));
          console.log(`[center] program created: ${c.program}`);
        }
        const programId = program.id;
        if (c.lessons > 0 && (await lessons.count({ where: { programId } })) === 0) {
          await lessons.save(Array.from({ length: c.lessons }, (_, i) => lessons.create({ programId, number: i + 1, topic: `Урок ${i + 1}` })));
          console.log(`[center] ${c.program}: ${c.lessons} empty lessons created`);
        }
        if (!course.defaultProgramId) await courses.update(course.id, { defaultProgramId: programId });
        courseOf.set(c.key, course);
        programOf.set(c.key, program);
      }

      const mentorOf = new Map<string, User>();
      for (const [i, mt] of CENTER_MENTORS.entries()) {
        let mentor = await users.findOne({ where: { role: Role.MENTOR, fullName: mt.fullName } });
        const given = normalizePhone(local.mentors?.find((x) => x.fullName === mt.fullName)?.phone);
        // «Ментор · 15 мкр»: shows in Пользователи which branch the person works at
        const position = `Ментор · ${CENTER_BRANCHES[mt.branch].name.replace(/^S7 Robotics · /, '')}`;
        if (!mentor) {
          const phone = given ?? `${PLACEHOLDER_PHONE_PREFIX}000${i + 1}`;
          if (await users.findOne({ where: { phone } })) throw new Error(`${phone} is already taken (mentor ${mt.fullName})`);
          mentor = await users.save(users.create({ role: Role.MENTOR, fullName: mt.fullName, position, phone, status: UserStatus.INVITED }));
          console.log(`[center] mentor created: ${mt.fullName}${given ? '' : ' (placeholder phone — set the real one in Пользователи)'}`);
        } else {
          const patch: Partial<User> = {};
          if (given && mentor.phone !== given) {
            const owner = await users.findOne({ where: { phone: given } });
            if (owner && owner.id !== mentor.id) throw new Error(`${given} already belongs to ${owner.fullName} (mentor ${mt.fullName})`);
            patch.phone = given;
          }
          if (!mentor.position) patch.position = position;
          if (Object.keys(patch).length) {
            await users.save(Object.assign(mentor, patch));
            console.log(`[center] mentor updated: ${mt.fullName} (${Object.keys(patch).join(', ')})`);
          }
        }
        if (mt.course) mentorOf.set(mt.course, mentor);
      }

      const firstBranch = await branches.findOne({ where: { name: CENTER_BRANCHES[0].name } });
      if (!firstBranch) throw new Error('no branch to put the groups in');
      const groups = m.getRepository(Group);
      for (const g of CENTER_GROUPS) {
        if (await groups.findOne({ where: { name: g.name } })) continue;
        await groups.save(
          groups.create({
            name: g.name,
            courseId: courseOf.get(g.course)!.id,
            branchId: firstBranch.id,
            mentorId: mentorOf.get(g.course)?.id ?? null,
            programId: programOf.get(g.course)!.id,
            programStartNumber: 1,
            schedule: [],
            status: GroupStatus.ACTIVE,
          }),
        );
        console.log(`[center] group created: ${g.name}`);
      }
    });
    console.log('[center] done');
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error('[center] failed:', (e as Error).message);
  process.exit(1);
});
