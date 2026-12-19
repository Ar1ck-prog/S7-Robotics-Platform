import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A child who joins a group mid-program can go through the program from another lesson: their lesson at a
 * session = the group's lesson + program_shift. New groups hold 5 children by default.
 */
export class StudentProgramShift1799100000000 implements MigrationInterface {
  name = 'StudentProgramShift1799100000000';
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE "group_enrollments" ADD COLUMN IF NOT EXISTS "program_shift" int NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "groups" ALTER COLUMN "capacity" SET DEFAULT 5`);
  }
  async down(q: QueryRunner) {
    await q.query(`ALTER TABLE "groups" ALTER COLUMN "capacity" SET DEFAULT 10`);
    await q.query(`ALTER TABLE "group_enrollments" DROP COLUMN IF EXISTS "program_shift"`);
  }
}
