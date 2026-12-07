/**
 * Fills a methodology program's lessons from a .docx with lesson cards (see methodology/docx-import.ts):
 *   npm run db:import-methodology -- "<path to .docx>" --program "LEGO WeDo" [--force]
 *   npm run db:import-methodology:prod -- ...
 *
 * Lesson N of the document goes to lesson N of the program (created if missing). Lessons that were already
 * edited by hand (topic is not the placeholder «Урок N» or goals are filled) are kept unless --force.
 * Presentations and videos are not in the .docx — upload them per lesson in «Методика».
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { DataSource } from 'typeorm';
import { cardToLesson, docxParagraphs, parseLessonCards } from '../methodology/docx-import';
import { MethodologyLesson, Program } from '../methodology/methodology.entities';
import { buildDataSourceOptions } from './data-source';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--program');
  const programName = arg('--program');
  const force = process.argv.includes('--force');
  if (!file || !programName) {
    console.error('usage: npm run db:import-methodology -- "<file.docx>" --program "<program name>" [--force]');
    process.exit(1);
  }
  const zip = unzipSync(readFileSync(file), { filter: (f) => f.name === 'word/document.xml' });
  const xml = zip['word/document.xml'];
  if (!xml) throw new Error('not a .docx: word/document.xml is missing');
  const lessons = parseLessonCards(docxParagraphs(strFromU8(xml))).map(cardToLesson);
  if (!lessons.length) throw new Error('no «Урок N. …» cards (Heading 3) found in the document');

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
