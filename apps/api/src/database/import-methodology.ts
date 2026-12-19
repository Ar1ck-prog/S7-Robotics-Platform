/**
 * Fills a methodology program's lessons from a .docx or .txt with lesson cards:
 *   npm run db:import-methodology -- "<path to .docx|.txt>" --program "LEGO WeDo" [--force] [--quizzes] [--dry-run] [--expect-lessons N]
 *   npm run db:import-methodology:prod -- ...
 *
 * Lesson N of the document goes to lesson N of the program (created if missing). Lessons that were already
 * edited by hand (topic is not the placeholder «Урок N» or goals are filled) are kept unless --force.
 * The text before the first card (tips for teachers) becomes the program description (kept if set, unless --force).
 * --quizzes also fills lesson quizzes from the built-in WeDo set (overwrites existing ones).
 * Presentations and videos are not in the .docx — upload them per lesson in «Методика».
 */
import 'reflect-metadata';
import { readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { DataSource } from 'typeorm';
import { cardToLesson, docxParagraphs, introText, parseLessonCards } from '../methodology/docx-import';
import { wedoQuizFor } from '../methodology/programs.service';
import { parseTxtLessonCards } from '../methodology/txt-import';
import { Material, MaterialKind, MaterialStatus, MethodologyLesson, Program } from '../methodology/methodology.entities';
import { StorageService } from '../storage/storage.service';
import { randomUUID } from 'node:crypto';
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
  let intro = '';
  if (extension === '.docx') {
    const zip = unzipSync(readFileSync(file), { filter: (f) => f.name === 'word/document.xml' });
    const xml = zip['word/document.xml'];
    if (!xml) throw new Error('not a .docx: word/document.xml is missing');
    const paras = docxParagraphs(strFromU8(xml));
    cards = parseLessonCards(paras);
    intro = introText(paras);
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
  const storage = new StorageService();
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
        const plan = l.plan.map((st) =>
          st.title.length <= 160 ? st : { ...st, title: `${st.title.slice(0, 150).replace(/\s+\S*$/, '')}…`, description: [st.title, st.description].filter(Boolean).join('\n\n') },
        );
        const data = { topic: l.topic, goals: l.goals, plan, equipment: l.equipment, parentSummary: l.parentSummary, homework: l.homework };
        if (!existing) {
          await repo.save(repo.create({ programId: program.id, number: l.number, ...data }));
          created++;
        } else if (force || (existing.topic === `Урок ${l.number}` && !existing.goals)) {
          await repo.save(Object.assign(existing, data));
          updated++;
        } else kept++;
      }
      if (intro && (force || !program.description)) {
        await m.update(Program, program.id, { description: intro.slice(0, 20000) });
        console.log('[methodology] teacher tips saved as the program description');
      }
      if (process.argv.includes('--quizzes')) {
        let quizzes = 0;
        for (const l of await repo.find({ where: { programId: program.id } })) {
          const quiz = wedoQuizFor(l.number);
          if (!quiz.length) continue;
          await repo.update(l.id, { quiz });
          quizzes++;
        }
        console.log(`[methodology] WeDo quizzes filled: ${quizzes}`);
      }
      const firstLesson = await repo.findOne({ where: { programId: program.id, number: 1 } });
      if (firstLesson) {
        const sourceTitle = 'Исходный файл программы — полный план 24 недели';
        const sourceExists = await m.getRepository(Material).findOne({ where: { lessonId: firstLesson.id, title: sourceTitle } });
        if (!sourceExists) {
          await storage.ensureBucket();
          const sourceId = randomUUID();
          const sourceKey = `methodology/${program.id}/${firstLesson.id}/${sourceId}/source${extname(file).toLowerCase()}`;
          await storage.putFile(sourceKey, file, 'text/plain; charset=utf-8');
          await m.getRepository(Material).save(m.getRepository(Material).create({
            id: sourceId,
            lessonId: firstLesson.id,
            title: sourceTitle,
            kind: MaterialKind.DOCUMENT,
            originalName: file.split('/').pop()!.slice(0, 255),
            originalKey: sourceKey,
            mimeType: 'text/plain; charset=utf-8',
            size: statSync(file).size,
            version: 1,
            rootId: null,
            status: MaterialStatus.READY,
            pages: 0,
            outputPrefix: null,
            sortOrder: -1,
            uploadedById: null,
          }));
          console.log('[methodology] original source attached for admin download');
        } else {
          console.log('[methodology] original source already attached — kept');
        }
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
