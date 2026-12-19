import { MigrationInterface, QueryRunner } from 'typeorm';

/** A mentor/admin can teach another program lesson at a session; later sessions follow on from it. */
export class LessonProgramPick1799000000000 implements MigrationInterface {
  name = 'LessonProgramPick1799000000000';
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "program_number_manual" int`);
  }
  async down(q: QueryRunner) {
    await q.query(`ALTER TABLE "lessons" DROP COLUMN IF EXISTS "program_number_manual"`);
  }
}
