import { MigrationInterface, QueryRunner } from "typeorm";

export class CenterStructure1796587059465 implements MigrationInterface {
    name = 'CenterStructure1796587059465'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "branches" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(120) NOT NULL, "address" character varying(255), "phone" character varying(20), "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_7f37d3b42defea97f1df0d19535" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "courses" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(120) NOT NULL, "direction" character varying(60) NOT NULL, "level" character varying(60), "description" text, "age_from" integer, "age_to" integer, "color" character varying(9) NOT NULL DEFAULT '#1E9BE6', "default_program_id" uuid, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_3f70a487cc718ad8eda4e6d58c9" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TYPE "public"."group_status" AS ENUM('recruiting', 'active', 'paused', 'archived')`);
        await queryRunner.query(`CREATE TABLE "groups" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(120) NOT NULL, "course_id" uuid NOT NULL, "branch_id" uuid NOT NULL, "mentor_id" uuid, "program_id" uuid, "program_start_number" integer NOT NULL DEFAULT '1', "schedule" jsonb NOT NULL DEFAULT '[]', "room" character varying(60), "capacity" integer NOT NULL DEFAULT '10', "status" "public"."group_status" NOT NULL DEFAULT 'active', "start_date" date, "end_date" date, CONSTRAINT "PK_659d1483316afb28afd3a90646e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_b61a35e72ff621fcd717d74fce" ON "groups" ("course_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_a2a39f99d587813ada6f1a12ed" ON "groups" ("branch_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_d933c06ab6d7ac8675f4803e1b" ON "groups" ("mentor_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_987149d2f3fd0b72140bd5c713" ON "groups" ("program_id") `);
        await queryRunner.query(`CREATE TYPE "public"."student_status" AS ENUM('trial', 'active', 'paused', 'left')`);
        await queryRunner.query(`CREATE TABLE "students" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "full_name" character varying(160) NOT NULL, "birth_date" date, "photo_key" character varying(255), "school" character varying(160), "notes" text, "status" "public"."student_status" NOT NULL DEFAULT 'active', CONSTRAINT "PK_7d7f07271ad4ce999880713f05e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TYPE "public"."parent_relation" AS ENUM('mother', 'father', 'guardian', 'other')`);
        await queryRunner.query(`CREATE TABLE "parent_students" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "parent_id" uuid NOT NULL, "student_id" uuid NOT NULL, "relation" "public"."parent_relation" NOT NULL DEFAULT 'mother', "is_primary" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_2707b9be03fad93515167debe7a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_0b5ad7b1365e1d5e0181e86cbc" ON "parent_students" ("parent_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_5b645c512c1e80fa277f034ab6" ON "parent_students" ("student_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_ddb67bf1fa28d3628ac222e46e" ON "parent_students" ("parent_id", "student_id") WHERE deleted_at IS NULL`);
        await queryRunner.query(`CREATE TABLE "group_enrollments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "group_id" uuid NOT NULL, "student_id" uuid NOT NULL, "start_date" date NOT NULL, "end_date" date, "end_reason" character varying(255), CONSTRAINT "PK_0d6111a0d2e5a2923ce0c19b259" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_e53d026f9300bd481b2b7a020b" ON "group_enrollments" ("student_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_9195644880f422d5c85af5ea01" ON "group_enrollments" ("group_id", "student_id") `);
        await queryRunner.query(`CREATE TYPE "public"."lesson_status" AS ENUM('planned', 'done', 'cancelled')`);
        await queryRunner.query(`CREATE TABLE "lessons" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "group_id" uuid NOT NULL, "starts_at" TIMESTAMP WITH TIME ZONE NOT NULL, "ends_at" TIMESTAMP WITH TIME ZONE NOT NULL, "status" "public"."lesson_status" NOT NULL DEFAULT 'planned', "mentor_id" uuid, "program_number" integer, "original_starts_at" TIMESTAMP WITH TIME ZONE, "cancel_reason" character varying(255), "cancelled_by_center" boolean NOT NULL DEFAULT false, "room" character varying(60), "methodology_notified_at" TIMESTAMP WITH TIME ZONE, "feedback_sent_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_9b9a8d455cac672d262d7275730" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_08e67ea642d60d96cfca6be959" ON "lessons" ("starts_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_daf0cf090ddb8a48712d1f7169" ON "lessons" ("mentor_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_3894b17410edc333e3a3c19fab" ON "lessons" ("group_id", "starts_at") `);
        await queryRunner.query(`CREATE TYPE "public"."attendance_status" AS ENUM('present', 'absent', 'excused', 'late')`);
        await queryRunner.query(`CREATE TABLE "attendance" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "lesson_id" uuid NOT NULL, "student_id" uuid NOT NULL, "status" "public"."attendance_status" NOT NULL, "comment" character varying(255), "marked_by_id" uuid, "marked_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ee0ffe42c1f1a01e72b725c0cb2" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_231d6c08ae2a023f6e64fef4b5" ON "attendance" ("lesson_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_6200532f3ef99f639a27bdcae7" ON "attendance" ("student_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_ea4e8be044e4fb1879e67fdb90" ON "attendance" ("lesson_id", "student_id") `);
        await queryRunner.query(`CREATE TABLE "lesson_feedback" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "lesson_id" uuid NOT NULL, "student_id" uuid, "text" text NOT NULL DEFAULT '', "skill_ids" uuid array NOT NULL DEFAULT '{}', "rating" integer, "media" jsonb NOT NULL DEFAULT '[]', "author_id" uuid, CONSTRAINT "PK_bee9bcf7d45a1c2f16d20923ce1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_8dbce16cf8ea782d7aa8ace34a" ON "lesson_feedback" ("lesson_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_714d663db5380df763634496ae" ON "lesson_feedback" ("student_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_9309918dc421c36fa365c91ba6" ON "lesson_feedback" ("lesson_id", "student_id") WHERE deleted_at IS NULL`);
        await queryRunner.query(`ALTER TABLE "groups" ADD CONSTRAINT "FK_b61a35e72ff621fcd717d74fce6" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "groups" ADD CONSTRAINT "FK_a2a39f99d587813ada6f1a12ed3" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "groups" ADD CONSTRAINT "FK_d933c06ab6d7ac8675f4803e1b5" FOREIGN KEY ("mentor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "parent_students" ADD CONSTRAINT "FK_0b5ad7b1365e1d5e0181e86cbc5" FOREIGN KEY ("parent_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "parent_students" ADD CONSTRAINT "FK_5b645c512c1e80fa277f034ab6c" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "group_enrollments" ADD CONSTRAINT "FK_e49a331a2281bbe5250fcf617ab" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "group_enrollments" ADD CONSTRAINT "FK_e53d026f9300bd481b2b7a020b9" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lessons" ADD CONSTRAINT "FK_0a55df52bea3eec58e4a86e40f7" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lessons" ADD CONSTRAINT "FK_daf0cf090ddb8a48712d1f71698" FOREIGN KEY ("mentor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "attendance" ADD CONSTRAINT "FK_231d6c08ae2a023f6e64fef4b5f" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "attendance" ADD CONSTRAINT "FK_6200532f3ef99f639a27bdcae7f" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lesson_feedback" ADD CONSTRAINT "FK_8dbce16cf8ea782d7aa8ace34a2" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "lesson_feedback" DROP CONSTRAINT "FK_8dbce16cf8ea782d7aa8ace34a2"`);
        await queryRunner.query(`ALTER TABLE "attendance" DROP CONSTRAINT "FK_6200532f3ef99f639a27bdcae7f"`);
        await queryRunner.query(`ALTER TABLE "attendance" DROP CONSTRAINT "FK_231d6c08ae2a023f6e64fef4b5f"`);
        await queryRunner.query(`ALTER TABLE "lessons" DROP CONSTRAINT "FK_daf0cf090ddb8a48712d1f71698"`);
        await queryRunner.query(`ALTER TABLE "lessons" DROP CONSTRAINT "FK_0a55df52bea3eec58e4a86e40f7"`);
        await queryRunner.query(`ALTER TABLE "group_enrollments" DROP CONSTRAINT "FK_e53d026f9300bd481b2b7a020b9"`);
        await queryRunner.query(`ALTER TABLE "group_enrollments" DROP CONSTRAINT "FK_e49a331a2281bbe5250fcf617ab"`);
        await queryRunner.query(`ALTER TABLE "parent_students" DROP CONSTRAINT "FK_5b645c512c1e80fa277f034ab6c"`);
        await queryRunner.query(`ALTER TABLE "parent_students" DROP CONSTRAINT "FK_0b5ad7b1365e1d5e0181e86cbc5"`);
        await queryRunner.query(`ALTER TABLE "groups" DROP CONSTRAINT "FK_d933c06ab6d7ac8675f4803e1b5"`);
        await queryRunner.query(`ALTER TABLE "groups" DROP CONSTRAINT "FK_a2a39f99d587813ada6f1a12ed3"`);
        await queryRunner.query(`ALTER TABLE "groups" DROP CONSTRAINT "FK_b61a35e72ff621fcd717d74fce6"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9309918dc421c36fa365c91ba6"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_714d663db5380df763634496ae"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_8dbce16cf8ea782d7aa8ace34a"`);
        await queryRunner.query(`DROP TABLE "lesson_feedback"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ea4e8be044e4fb1879e67fdb90"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_6200532f3ef99f639a27bdcae7"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_231d6c08ae2a023f6e64fef4b5"`);
        await queryRunner.query(`DROP TABLE "attendance"`);
        await queryRunner.query(`DROP TYPE "public"."attendance_status"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3894b17410edc333e3a3c19fab"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_daf0cf090ddb8a48712d1f7169"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_08e67ea642d60d96cfca6be959"`);
        await queryRunner.query(`DROP TABLE "lessons"`);
        await queryRunner.query(`DROP TYPE "public"."lesson_status"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9195644880f422d5c85af5ea01"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e53d026f9300bd481b2b7a020b"`);
        await queryRunner.query(`DROP TABLE "group_enrollments"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ddb67bf1fa28d3628ac222e46e"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5b645c512c1e80fa277f034ab6"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0b5ad7b1365e1d5e0181e86cbc"`);
        await queryRunner.query(`DROP TABLE "parent_students"`);
        await queryRunner.query(`DROP TYPE "public"."parent_relation"`);
        await queryRunner.query(`DROP TABLE "students"`);
        await queryRunner.query(`DROP TYPE "public"."student_status"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_987149d2f3fd0b72140bd5c713"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d933c06ab6d7ac8675f4803e1b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a2a39f99d587813ada6f1a12ed"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b61a35e72ff621fcd717d74fce"`);
        await queryRunner.query(`DROP TABLE "groups"`);
        await queryRunner.query(`DROP TYPE "public"."group_status"`);
        await queryRunner.query(`DROP TABLE "courses"`);
        await queryRunner.query(`DROP TABLE "branches"`);
    }

}
