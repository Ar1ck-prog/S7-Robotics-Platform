/**
 * Puts the centre's group lists and paper attendance into the CRM:
 *   npm run db:import-roster -- roster.local.json --dry-run
 *   npm run db:import-roster -- roster.local.json
 *   npm run db:import-roster:prod -- /tmp/roster.local.json      (on a built server)
 *
 * The file (see RosterFile in src/center/roster-import.ts):
 *   { "branch": "S7 Орталық",
 *     "groups": [{ "name": "B1", "course": "Б", "mentor": "Rasul", "since": "2026-12-01",
 *                  "students": ["Иса", { "name": "Кайнар", "since": "2026-12-14" }],
 *                  "lessons": [{ "date": "2026-12-05", "time": "10:00", "present": ["Иса"], "absent": [] }] }] }
 * Missing groups and children are created, children are enrolled from «since», lessons are created on the given dates
 * and marks written. Run again safely. Parents are not notified about these past marks.
 *
 * The file holds children's names: keep it out of git (*.local.json is ignored) and delete it from the server after.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { importRoster, RosterFile } from '../center/roster-import';
import { buildDataSourceOptions } from './data-source';

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!file) throw new Error('usage: npm run db:import-roster -- <roster.json> [--dry-run]');
  const dryRun = process.argv.includes('--dry-run');
  const roster = JSON.parse(readFileSync(file, 'utf8')) as RosterFile;
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    const db = new URL(process.env.DATABASE_URL ?? 'postgres://unknown');
    console.log(`[roster] target database: ${db.hostname}:${db.port || 5432}${db.pathname}`);
    const r = await importRoster(ds, roster, { dryRun });
    const list = (title: string, items: string[]) => items.length && console.log(`\n${title}:\n${items.map((s) => `  · ${s}`).join('\n')}`);
    console.log(`\n${dryRun ? 'DRY RUN — nothing written. Would do' : 'Done'}: ${r.createdLessons} lessons created, ${r.marks} marks`);
    list('New groups', r.createdGroups);
    list('New children (add parents in the card)', r.createdStudents);
    list('Enrolled', r.enrolled);
    list('Already there', r.skipped);
    list('Check by hand', r.warnings);
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
