import { MigrationInterface, QueryRunner } from 'typeorm';

/** Job titles of staff (CEO, partner, mentor…). */
export class PositionsAndLocale1796700000000 implements MigrationInterface {
  name = 'PositionsAndLocale1796700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "position" character varying(120)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP COLUMN "position"`);
  }
}
