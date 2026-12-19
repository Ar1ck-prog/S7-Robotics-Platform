import { MigrationInterface, QueryRunner } from 'typeorm';

/** «Класс» mode: the centre's tablets and the files mentors show on them. Plain PostgreSQL. */
export class Classroom1799200000000 implements MigrationInterface {
  name = 'Classroom1799200000000';
  async up(q: QueryRunner) {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "class_tablets" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" varchar(80) NOT NULL,
        "branch_id" uuid NULL REFERENCES "branches"("id") ON DELETE SET NULL,
        "sort_order" int NOT NULL DEFAULT 0,
        "token_hash" varchar(64) NULL,
        "pair_code_hash" varchar(64) NULL,
        "pair_code_expires_at" timestamptz NULL,
        "paired_at" timestamptz NULL,
        "last_seen_at" timestamptz NULL,
        "screen" jsonb NOT NULL DEFAULT '{"type":"idle","at":"","seq":0}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz NULL
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_class_tablets_branch" ON "class_tablets" ("branch_id")`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_class_tablets_token" ON "class_tablets" ("token_hash") WHERE token_hash IS NOT NULL`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "class_files" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "title" varchar(255) NOT NULL,
        "kind" varchar(20) NOT NULL,
        "original_name" varchar(255) NOT NULL,
        "original_key" varchar(400) NOT NULL,
        "mime_type" varchar(120) NOT NULL,
        "size" bigint NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'pending',
        "pages" int NOT NULL DEFAULT 0,
        "output_prefix" varchar(400) NULL,
        "error" text NULL,
        "uploaded_by_id" uuid NOT NULL REFERENCES "users"("id"),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz NULL
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_class_files_uploader" ON "class_files" ("uploaded_by_id")`);
  }
  async down(q: QueryRunner) {
    await q.query(`DROP TABLE IF EXISTS "class_files"`);
    await q.query(`DROP TABLE IF EXISTS "class_tablets"`);
  }
}
