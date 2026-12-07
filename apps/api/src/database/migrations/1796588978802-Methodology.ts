import { MigrationInterface, QueryRunner } from 'typeorm';

export class Methodology1796588978802 implements MigrationInterface {
  name = 'Methodology1796588978802';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "user_id" uuid NOT NULL, "type" character varying(40) NOT NULL, "title" character varying(200) NOT NULL, "body" text, "link" character varying(300), "data" jsonb, "read_at" TIMESTAMP WITH TIME ZONE, "delivered_at" TIMESTAMP WITH TIME ZONE, "dedup_key" character varying(160), CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_4b9358d8a649bfbd1aac36de71" ON "notifications" ("dedup_key") `);
    await queryRunner.query(`CREATE INDEX "IDX_5323ccd23482802bd9759e88ee" ON "notifications" ("user_id", "read_at") `);
    await queryRunner.query(
      `CREATE TABLE "programs" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(160) NOT NULL, "course_id" uuid, "description" text, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_d43c664bcaafc0e8a06dfd34e05" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_43adb2c703da411c63ad3a74be" ON "programs" ("course_id") `);
    await queryRunner.query(
      `CREATE TABLE "skills" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(120) NOT NULL, "direction" character varying(60), CONSTRAINT "PK_0d3212120f4ecedf90864d7e298" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "methodology_lessons" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "program_id" uuid NOT NULL, "number" integer NOT NULL, "topic" character varying(200) NOT NULL, "goals" text, "skill_ids" uuid array NOT NULL DEFAULT '{}', "plan" jsonb NOT NULL DEFAULT '[]', "equipment" text, "parent_summary" text, "homework" text, CONSTRAINT "PK_8c492a94ee972b3c5d398708564" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_b52d9e1428f1aa40e6e71fb63e" ON "methodology_lessons" ("program_id", "number") WHERE deleted_at IS NULL`);
    await queryRunner.query(`CREATE TYPE "public"."material_kind" AS ENUM('document', 'image', 'video')`);
    await queryRunner.query(`CREATE TYPE "public"."material_status" AS ENUM('pending', 'processing', 'ready', 'failed')`);
    await queryRunner.query(
      `CREATE TABLE "materials" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "lesson_id" uuid NOT NULL, "title" character varying(255) NOT NULL, "kind" "public"."material_kind" NOT NULL, "original_name" character varying(255) NOT NULL, "original_key" character varying(400) NOT NULL, "mime_type" character varying(120) NOT NULL, "size" bigint NOT NULL, "version" integer NOT NULL DEFAULT '1', "is_current" boolean NOT NULL DEFAULT true, "root_id" uuid, "status" "public"."material_status" NOT NULL DEFAULT 'pending', "pages" integer NOT NULL DEFAULT '0', "output_prefix" character varying(400), "error" text, "sort_order" integer NOT NULL DEFAULT '0', "uploaded_by_id" uuid, CONSTRAINT "PK_2fd1a93ecb222a28bef28663fa0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_eb36dc5ce28aa525139b21397a" ON "materials" ("lesson_id") `);
    await queryRunner.query(
      `CREATE TABLE "material_views" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "material_id" uuid NOT NULL, "user_id" uuid NOT NULL, "group_lesson_id" uuid, "page" integer, "ip" character varying(64), CONSTRAINT "PK_d671aaa9866593e0ddde419bf95" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_45e7f1db13c2aaedb3dfff527d" ON "material_views" ("material_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_cd7b724bd45a1ce039441c5a78" ON "material_views" ("user_id", "created_at") `);
    await queryRunner.query(
      `ALTER TABLE "notifications" ADD CONSTRAINT "FK_9a8a82462cab47c73d25f49261f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "programs" ADD CONSTRAINT "FK_43adb2c703da411c63ad3a74bec" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "methodology_lessons" ADD CONSTRAINT "FK_445c53643c97fb4626bf8d3c90c" FOREIGN KEY ("program_id") REFERENCES "programs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "materials" ADD CONSTRAINT "FK_eb36dc5ce28aa525139b21397aa" FOREIGN KEY ("lesson_id") REFERENCES "methodology_lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "material_views" ADD CONSTRAINT "FK_45e7f1db13c2aaedb3dfff527dd" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "material_views" ADD CONSTRAINT "FK_63bc634cc17d20882b2d316d4f5" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "material_views" ADD CONSTRAINT "FK_25fccd371b82634e2ed46e7bca2" FOREIGN KEY ("group_lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    // groups/courses point to a program; deleting a program detaches them
    await queryRunner.query(`UPDATE "groups" SET "program_id" = NULL WHERE "program_id" IS NOT NULL AND "program_id" NOT IN (SELECT id FROM programs)`);
    await queryRunner.query(
      `UPDATE "courses" SET "default_program_id" = NULL WHERE "default_program_id" IS NOT NULL AND "default_program_id" NOT IN (SELECT id FROM programs)`,
    );
    await queryRunner.query(
      `ALTER TABLE "groups" ADD CONSTRAINT "FK_groups_program" FOREIGN KEY ("program_id") REFERENCES "programs"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" ADD CONSTRAINT "FK_courses_default_program" FOREIGN KEY ("default_program_id") REFERENCES "programs"("id") ON DELETE SET NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "courses" DROP CONSTRAINT IF EXISTS "FK_courses_default_program"`);
    await queryRunner.query(`ALTER TABLE "groups" DROP CONSTRAINT IF EXISTS "FK_groups_program"`);
    await queryRunner.query(`ALTER TABLE "material_views" DROP CONSTRAINT "FK_25fccd371b82634e2ed46e7bca2"`);
    await queryRunner.query(`ALTER TABLE "material_views" DROP CONSTRAINT "FK_63bc634cc17d20882b2d316d4f5"`);
    await queryRunner.query(`ALTER TABLE "material_views" DROP CONSTRAINT "FK_45e7f1db13c2aaedb3dfff527dd"`);
    await queryRunner.query(`ALTER TABLE "materials" DROP CONSTRAINT "FK_eb36dc5ce28aa525139b21397aa"`);
    await queryRunner.query(`ALTER TABLE "methodology_lessons" DROP CONSTRAINT "FK_445c53643c97fb4626bf8d3c90c"`);
    await queryRunner.query(`ALTER TABLE "programs" DROP CONSTRAINT "FK_43adb2c703da411c63ad3a74bec"`);
    await queryRunner.query(`ALTER TABLE "notifications" DROP CONSTRAINT "FK_9a8a82462cab47c73d25f49261f"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_cd7b724bd45a1ce039441c5a78"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_45e7f1db13c2aaedb3dfff527d"`);
    await queryRunner.query(`DROP TABLE "material_views"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_eb36dc5ce28aa525139b21397a"`);
    await queryRunner.query(`DROP TABLE "materials"`);
    await queryRunner.query(`DROP TYPE "public"."material_status"`);
    await queryRunner.query(`DROP TYPE "public"."material_kind"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b52d9e1428f1aa40e6e71fb63e"`);
    await queryRunner.query(`DROP TABLE "methodology_lessons"`);
    await queryRunner.query(`DROP TABLE "skills"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_43adb2c703da411c63ad3a74be"`);
    await queryRunner.query(`DROP TABLE "programs"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_5323ccd23482802bd9759e88ee"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_4b9358d8a649bfbd1aac36de71"`);
    await queryRunner.query(`DROP TABLE "notifications"`);
  }
}
