/**
 * Demo data (spec §10). Usage:
 *   npm run db:seed              — seeds an empty database (refuses if students exist)
 *   npm run db:seed -- --if-empty — silently skips when data exists (used by the Docker entrypoint)
 * Demo password: SEED_DEMO_PASSWORD (default Demo123!).
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { AuthService } from '../../auth/auth.service';
import { todayLocal } from '../../common/time';
import { buildDataSourceOptions } from '../data-source';
import { DEMO_PHONES, seedCenter, seedLessons, seedStudents, seedUsers } from './center.seed';
import { seedChats } from './chat.seed';
import { seedClasswork } from './classwork.seed';
import { seedTasks } from './tasks.seed';
import { seedFinance } from './finance.seed';
import { seedLeads } from './leads.seed';
import { seedInventory } from './inventory.seed';
import { seedMethodology } from './methodology.seed';
import { rng, type SeedContext } from './seed-context';

async function main() {
  const ifEmpty = process.argv.includes('--if-empty');
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    // real courses/groups without students (after db:clean-demo + db:center) also count as data — never seed over them
    const [{ count }] = await ds.query(
      `SELECT ((SELECT count(*) FROM students) + (SELECT count(*) FROM groups) + (SELECT count(*) FROM courses))::int AS count`,
    );
    if (count > 0) {
      console.log(ifEmpty ? '[seed] data already present — skipped' : '[seed] database is not empty — refusing to seed');
      if (!ifEmpty) process.exitCode = 1;
      return;
    }
    const password = process.env.SEED_DEMO_PASSWORD || 'Demo123!';
    const hash = await AuthService.hashPassword(password);
    await ds.transaction(async (m) => {
      const ctx: SeedContext = {
        ds: m,
        r: rng(7),
        today: todayLocal(),
        admins: [],
        mentors: [],
        parents: [],
        courses: [],
        groups: [],
        students: [],
        primaryParent: new Map(),
      };
      await seedUsers(ctx, hash);
      await seedCenter(ctx);
      await seedStudents(ctx);
      await seedLessons(ctx);
      await seedMethodology(ctx);
      await seedClasswork(ctx);
      await seedChats(ctx);
      await seedTasks(ctx);
      await seedFinance(ctx);
      await seedLeads(ctx);
      await seedInventory(ctx);
    });
    console.log('[seed] done');
    console.log(`  admin  ${DEMO_PHONES.admin}  (password from BOOTSTRAP_ADMIN_PASSWORD if it existed, else ${password})`);
    console.log(`  mentor ${DEMO_PHONES.mentor}  ${password}`);
    console.log(`  parent ${DEMO_PHONES.parent}  ${password}`);
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error('[seed] failed:', e);
  process.exit(1);
});
