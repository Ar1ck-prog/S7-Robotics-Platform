import { MigrationInterface, QueryRunner } from 'typeorm';

/** Schools with one lesson a week: the program opens the next lesson every Saturday morning, not 12 h before the session. */
export class ProgramWeeklyRelease1799300000000 implements MigrationInterface {
  name = 'ProgramWeeklyRelease1799300000000';
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "weekly_release" boolean NOT NULL DEFAULT false`);
  }
  async down(q: QueryRunner) {
    await q.query(`ALTER TABLE "programs" DROP COLUMN IF EXISTS "weekly_release"`);
  }
}
