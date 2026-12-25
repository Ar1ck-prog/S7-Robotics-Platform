import { MigrationInterface, QueryRunner } from 'typeorm';

/** Several groups at once: a tablet belongs to the mentor (and group) who took it for the lesson, until held_until. */
export class TabletHold1799400000000 implements MigrationInterface {
  name = 'TabletHold1799400000000';
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE "class_tablets"
      ADD COLUMN IF NOT EXISTS "held_by_id" uuid,
      ADD COLUMN IF NOT EXISTS "held_group_id" uuid,
      ADD COLUMN IF NOT EXISTS "held_until" timestamptz`);
  }
  async down(q: QueryRunner) {
    await q.query(`ALTER TABLE "class_tablets" DROP COLUMN IF EXISTS "held_by_id", DROP COLUMN IF EXISTS "held_group_id", DROP COLUMN IF EXISTS "held_until"`);
  }
}
