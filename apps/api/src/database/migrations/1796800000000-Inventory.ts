import { MigrationInterface, QueryRunner } from 'typeorm';

/** Stock of the centre: kits, tablets, spare parts — and the history of every change. */
export class Inventory1796800000000 implements MigrationInterface {
  name = 'Inventory1796800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TYPE "inventory_category" AS ENUM ('kit', 'tablet', 'computer', 'spare', 'furniture', 'other')`);
    await q.query(`CREATE TYPE "inventory_condition" AS ENUM ('ok', 'repair', 'broken', 'written_off')`);
    await q.query(`CREATE TYPE "inventory_move_kind" AS ENUM ('in', 'out', 'transfer', 'repair', 'fixed', 'write_off', 'report', 'count')`);
    await q.query(`
      CREATE TABLE "inventory_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "name" character varying(160) NOT NULL,
        "category" "inventory_category" NOT NULL DEFAULT 'kit',
        "code" character varying(40),
        "branch_id" uuid,
        "group_id" uuid,
        "quantity" integer NOT NULL DEFAULT 1,
        "min_quantity" integer,
        "condition" "inventory_condition" NOT NULL DEFAULT 'ok',
        "price" bigint,
        "notes" text,
        CONSTRAINT "PK_inventory_items" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_inventory_items_quantity" CHECK ("quantity" >= 0),
        CONSTRAINT "FK_inventory_items_branch" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_inventory_items_group" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE SET NULL
      )`);
    await q.query(`CREATE INDEX "IDX_inventory_items_category" ON "inventory_items" ("category")`);
    await q.query(`CREATE INDEX "IDX_inventory_items_branch" ON "inventory_items" ("branch_id")`);
    await q.query(`CREATE INDEX "IDX_inventory_items_group" ON "inventory_items" ("group_id")`);
    await q.query(`CREATE INDEX "IDX_inventory_items_condition" ON "inventory_items" ("condition")`);
    await q.query(`
      CREATE TABLE "inventory_moves" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "item_id" uuid NOT NULL,
        "kind" "inventory_move_kind" NOT NULL,
        "quantity" integer,
        "from_branch_id" uuid,
        "to_branch_id" uuid,
        "comment" text,
        "user_id" uuid,
        "resolved" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_inventory_moves" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inventory_moves_item" FOREIGN KEY ("item_id") REFERENCES "inventory_items"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_inventory_moves_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await q.query(`CREATE INDEX "IDX_inventory_moves_item" ON "inventory_moves" ("item_id", "created_at")`);
    await q.query(`CREATE INDEX "IDX_inventory_moves_open_reports" ON "inventory_moves" ("created_at") WHERE "kind" = 'report' AND NOT "resolved"`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "inventory_moves"`);
    await q.query(`DROP TABLE "inventory_items"`);
    await q.query(`DROP TYPE "inventory_move_kind"`);
    await q.query(`DROP TYPE "inventory_condition"`);
    await q.query(`DROP TYPE "inventory_category"`);
  }
}
