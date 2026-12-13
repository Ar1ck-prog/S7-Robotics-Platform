/**
 * Removes the demo data so the centre can start with its real groups:
 *   npm run db:clean-demo -- --yes          (dev, ts-node)
 *   npm run db:clean-demo:prod -- --yes     (built)
 *
 * Kept: administrators, branches, settings (incl. partner shares), contract templates, skills, the audit log.
 * Removed: students, parents, mentors, groups, lessons, methodology, money, tasks, chats, leads, notifications, inventory.
 * Then run `npm run db:center` to create the real courses, groups and mentors.
 * Uploaded files stay in object storage (unreferenced); nothing there is served without a database row.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './data-source';

/** Every table holding centre data except the kept ones above (order does not matter: one TRUNCATE). */
const WIPE = [
  'attendance',
  'lesson_feedback',
  'lessons',
  'group_enrollments',
  'groups',
  'parent_students',
  'students',
  'payment_reminders',
  'payments',
  'invoices',
  'recalculations',
  'discounts',
  'contracts',
  'tariffs',
  'expenses',
  'mentor_payrolls',
  'mentor_pay_schemes',
  'leads',
  'wa_messages',
  'wa_conversations',
  'whatsapp_webhook_events',
  'task_comments',
  'tasks',
  'messages',
  'chat_participants',
  'chat_threads',
  'notifications',
  'material_views',
  'materials',
  'methodology_lessons',
  'programs',
  'courses',
  'inventory_moves',
  'inventory_items',
  'otp_codes',
  'user_invites',
];

async function main() {
  if (!process.argv.includes('--yes')) {
    console.error('[clean] this deletes all students, parents, mentors, groups and money records. Re-run with --yes');
    process.exit(1);
  }
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await ds.transaction(async (m) => {
      const existing: { tablename: string }[] = await m.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`);
      const names = new Set(existing.map((t) => t.tablename));
      const tables = WIPE.filter((t) => names.has(t));
      await m.query(`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY`);
      await m.query(`DELETE FROM refresh_tokens WHERE user_id IN (SELECT id FROM users WHERE role <> 'ADMIN')`);
      const [{ others, admins }] = await m.query(
        `SELECT count(*) FILTER (WHERE role <> 'ADMIN')::int AS others, count(*) FILTER (WHERE role = 'ADMIN')::int AS admins FROM users`,
      );
      await m.query(`DELETE FROM users WHERE role <> 'ADMIN'`);
      console.log(`[clean] emptied ${tables.length} tables, removed ${others} non-admin accounts, kept ${admins} admins`);
    });
    console.log('[clean] done — now run `npm run db:center` for the real groups');
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error('[clean] failed:', (e as Error).message);
  process.exit(1);
});
