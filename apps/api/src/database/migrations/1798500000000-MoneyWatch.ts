import { MigrationInterface, QueryRunner } from 'typeorm';

/** «Куда уходят деньги»: findings the admin checked and hid. */
export class MoneyWatch1798500000000 implements MigrationInterface {
  name = 'MoneyWatch1798500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "money_watch_dismissals" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "key" character varying(500) NOT NULL,
        "type" character varying(40) NOT NULL,
        "period" date NOT NULL,
        "amount" bigint NOT NULL DEFAULT 0,
        "note" text,
        "created_by_id" uuid,
        CONSTRAINT "PK_money_watch_dismissals" PRIMARY KEY ("id")
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_money_watch_dismissals_period_key" ON "money_watch_dismissals" ("period", "key")`);
    // The AI assistant tool get_money_watch reads under the SELECT-only role (see AiDataAccess); grant it the two
    // tables it needs beyond AI_READABLE_TABLES. Best effort: databases without the role skip this quietly.
    await q.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 's7_ai_reader') THEN
          GRANT SELECT ON "money_watch_dismissals", "recalculations" TO s7_ai_reader;
        END IF;
      EXCEPTION WHEN others THEN
        RAISE NOTICE 'money watch grant skipped: %', SQLERRM;
      END $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "money_watch_dismissals"`);
  }
}
