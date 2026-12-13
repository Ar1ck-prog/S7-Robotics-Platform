import { MigrationInterface, QueryRunner } from 'typeorm';

/** «Куда уходят деньги»: findings the admin checked and hid. */
export class MoneyWatch1796900000000 implements MigrationInterface {
  name = 'MoneyWatch1796900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "money_watch_dismissals" (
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
    await q.query(`CREATE UNIQUE INDEX "IDX_money_watch_dismissals_period_key" ON "money_watch_dismissals" ("period", "key")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "money_watch_dismissals"`);
  }
}
