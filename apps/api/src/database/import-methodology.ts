/**
 * Fills a methodology program's lessons from a .docx or .txt with lesson cards:
 *   npm run db:import-methodology -- "<path to .docx|.txt>" --program "LEGO WeDo" [--force] [--dry-run] [--expect-lessons N]
 *   npm run db:import-methodology:prod -- ...
 *
 * Lesson N of the document goes to lesson N of the program (created if missing). Lessons that were already
 * edited by hand (topic is not the placeholder «Урок N» or goals are filled) are kept unless --force.
 * Presentations and videos are not in the .docx — upload them per lesson in «Методика».
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { DataSource } from 'typeorm';
import { cardToLesson, docxParagraphs, parseLessonCards } from '../methodology/docx-import';
import { parseTxtLessonCards } from '../methodology/txt-import';
import { MethodologyLesson, Program } from '../methodology/methodology.entities';
import { buildDataSourceOptions } from './data-source';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function expectedCount() {
  const value = arg('--expect-lessons');
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < 1) throw new Error('--expect-lessons must be a positive integer');
  return Number(value);
}

function validateLessons(numbers: number[], expected: number | undefined) {
  const duplicate = [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))];
  if (duplicate.length) throw new Error('duplicate lesson numbers in source: ' + duplicate.join(', '));
  const missing = expected ? Array.from({ length: expected }, (_, i) => i + 1).filter((n) => !numbers.includes(n)) : [];
  const unexpected = expected ? numbers.filter((n) => n > expected) : [];
  if (expected && (numbers.length !== expected || missing.length || unexpected.length)) {
    throw new Error('expected ' + expected + ' lessons; found ' + numbers.length + '; missing: ' + (missing.join(', ') || 'none') + '; out of range: ' + (unexpected.join(', ') || 'none'));
  }
  return { missing };
}

async function main() {
  const file = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--program');
  const programName = arg('--program');
  const force = process.argv.includes('--force');
  const dryRun = process.argv.includes('--dry-run');
  const expected = expectedCount();
  if (!file || !programName) {
    console.error('usage: npm run db:import-methodology -- "<file.docx|.txt>" --program "<program name>" [--force] [--dry-run] [--expect-lessons N]');
    process.exit(1);
  }
  const extension = extname(file).toLowerCase();
  let cards;
  if (extension === '.docx') {
    const zip = unzipSync(readFileSync(file), { filter: (f) => f.name === 'word/document.xml' });
    const xml = zip['word/document.xml'];
    if (!xml) throw new Error('not a .docx: word/document.xml is missing');
    cards = parseLessonCards(docxParagraphs(strFromU8(xml)));
  } else if (extension === '.txt') {
    cards = parseTxtLessonCards(readFileSync(file, 'utf8'));
  } else {
    throw new Error('unsupported source type «' + (extension || 'no extension') + '»: expected .docx or .txt');
  }
  const lessons = cards.map(cardToLesson);
  if (!lessons.length) throw new Error('no explicitly numbered «Урок N», «Занятие N» or «N-сабақ» cards found in the document');
  const report = validateLessons(lessons.map((lesson) => lesson.number), expected);
  console.log('[methodology] source: ' + extension.slice(1) + '; ' + lessons.length + ' cards; lesson numbers: ' + lessons.map((lesson) => lesson.number).join(', ') + (expected ? '; expected: ' + expected + '; missing: ' + (report.missing.join(', ') || 'none') : ''));
  if (dryRun) {
    console.log('[methodology] dry run: source validated; no database connection or changes made');
    return;
  }

  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await ds.transaction(async (m) => {
      const program = await m.getRepository(Program).findOne({ where: { name: programName } });
      if (!program) throw new Error(`program «${programName}» not found (create it in «Методика» or run db:center)`);
      const repo = m.getRepository(MethodologyLesson);
      let created = 0;
      let updated = 0;
      let kept = 0;
      for (const l of lessons) {
        const existing = await repo.findOne({ where: { programId: program.id, number: l.number } });
        const data = { topic: l.topic, goals: l.goals, plan: l.plan, equipment: l.equipment, parentSummary: l.parentSummary, homework: l.homework };
        if (!existing) {
          await repo.save(repo.create({ programId: program.id, number: l.number, ...data }));
          created++;
        } else if (force || (existing.topic === `Урок ${l.number}` && !existing.goals)) {
          await repo.save(Object.assign(existing, data));
          updated++;
        } else kept++;
      }
      console.log(`[methodology] ${program.name}: ${lessons.length} cards read — ${updated} filled, ${created} created, ${kept} kept (edited by hand; --force overwrites)`);
    });
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error('[methodology] failed:', (e as Error).message);
  process.exit(1);
});
