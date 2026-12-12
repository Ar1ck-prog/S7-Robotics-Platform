/**
 * Loads the centre's student sheet into the CRM:
 *   npm run db:import-students -- students.local.csv --dry-run --review
 *   npm run db:import-students -- students.local.csv --start 2026-09-01 [--raise-capacity]
 *   npm run db:import-students:prod -- /tmp/students.csv ...
 *
 * The file is the Google Sheets tab «Ученик» saved as CSV (Файл → Скачать → CSV):
 *   ФИО ученика | Программа (A/B) | Группа (A1, B1, S7 …) | Телефон | Дата оплаты | Стоимость | Когда оплачен | Использовано | примечание
 * For every child: student → group (a missing group is created in the course of «Программа»), one parent account per
 * phone (brothers and sisters share it), an active contract with the price and payment day. Invoices are not issued
 * here (parents would get messages at once): they come on the 1st of the month, or press «Начислить» in Оплаты.
 * Run again safely: a child already in that group is skipped. --dry-run shows what would happen and writes nothing.
 *
 * The file holds children's names and parent phones: keep it out of git (*.local.csv is ignored) and pass it to
 * the server privately, then delete it.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { importStudents, parseStudentsCsv } from '../center/student-import';
import { buildDataSourceOptions } from './data-source';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--start');
  if (!file) throw new Error('usage: npm run db:import-students -- <file.csv> [--dry-run] [--start YYYY-MM-DD]');
  const startDate = arg('--start');
  if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new Error('--start: YYYY-MM-DD');
  const dryRun = process.argv.includes('--dry-run');
  const raiseCapacity = process.argv.includes('--raise-capacity');
  if (!dryRun && !startDate) throw new Error('--start YYYY-MM-DD is required for a real run: the real first day of the enrollments and contracts');
  const rows = parseStudentsCsv(readFileSync(file, 'utf8'));
  console.log(`[students] ${rows.length} rows with a name in ${file}`);

  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    const db = new URL(process.env.DATABASE_URL ?? '');
    console.log(`[students] target database: ${db.hostname}:${db.port || 5432}${db.pathname} (${process.env.NODE_ENV ?? 'development'})`);
    const r = await importStudents(ds, rows, { startDate, dryRun, raiseCapacity });
    const list = (title: string, items: string[]) => items.length && console.log(`\n${title}:\n${items.map((s) => `  · ${s}`).join('\n')}`);
    console.log(`\n${dryRun ? 'DRY RUN — nothing written. Would create' : 'Created'}: ${r.students} students, ${r.parents} parent accounts, ${r.contracts} contracts`);
    list('New groups (set branch, mentor and schedule in «Группы»)', r.createdGroups);
    list('New tariffs', r.createdTariffs);
    list('Group capacity raised', r.capacityRaised);
    list('Over capacity — not changed (pass --raise-capacity or edit the group)', r.overCapacity);
    if (process.argv.includes('--review'))
      list(
        'Review (phones masked)',
        r.planned.map((p) => `#${p.line} ${p.fullName} → ${p.group} · ${p.phone ?? 'нет телефона'}${p.sharedParent ? ' (общий родитель)' : ''} · ${p.price ? `${p.price} ₸` : 'нет цены'} · день оплаты ${p.paymentDay ?? '—'} · ${p.contract ? 'договор' : 'без договора'}`),
      );
    list('Already there, skipped', r.skipped);
    list('Check by hand', r.warnings);
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error('[students] failed:', (e as Error).message);
  process.exit(1);
});
