import { MigrationInterface, QueryRunner } from 'typeorm';

export class Tasks1796616898113 implements MigrationInterface {
  name = 'Tasks1796616898113';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."task_status" AS ENUM('new', 'in_progress', 'done')`);
    await queryRunner.query(`CREATE TYPE "public"."task_priority" AS ENUM('low', 'normal', 'high')`);
    await queryRunner.query(
      `CREATE TABLE "tasks" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "title" character varying(200) NOT NULL, "description" text, "created_by_id" uuid NOT NULL, "assignee_id" uuid NOT NULL, "status" "public"."task_status" NOT NULL DEFAULT 'new', "priority" "public"."task_priority" NOT NULL DEFAULT 'normal', "due_at" TIMESTAMP WITH TIME ZONE, "group_id" uuid, "student_id" uuid, "completed_at" TIMESTAMP WITH TIME ZONE, "reminders_sent" character varying array NOT NULL DEFAULT '{}', CONSTRAINT "PK_8d12ff38fcc62aaba2cab748772" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_855d484825b715c545349212c7" ON "tasks" ("assignee_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_6086c8dafbae729a930c04d865" ON "tasks" ("status") `);
    await queryRunner.query(`CREATE INDEX "IDX_5374ac1b4cd44c7384e3c3478b" ON "tasks" ("due_at") `);
    await queryRunner.query(
      `CREATE TABLE "task_comments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "task_id" uuid NOT NULL, "author_id" uuid NOT NULL, "text" text NOT NULL, CONSTRAINT "PK_83b99b0b03db29d4cafcb579b77" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_ba9e465cfc707006e60aae5994" ON "task_comments" ("task_id") `);
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "FK_tasks_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "FK_tasks_assignee" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "task_comments" ADD CONSTRAINT "FK_task_comments_task" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "task_comments" ADD CONSTRAINT "FK_task_comments_author" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "task_comments" DROP CONSTRAINT "FK_task_comments_author"`);
    await queryRunner.query(`ALTER TABLE "task_comments" DROP CONSTRAINT "FK_task_comments_task"`);
    await queryRunner.query(`ALTER TABLE "tasks" DROP CONSTRAINT "FK_tasks_assignee"`);
    await queryRunner.query(`ALTER TABLE "tasks" DROP CONSTRAINT "FK_tasks_created_by"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ba9e465cfc707006e60aae5994"`);
    await queryRunner.query(`DROP TABLE "task_comments"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_5374ac1b4cd44c7384e3c3478b"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_6086c8dafbae729a930c04d865"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_855d484825b715c545349212c7"`);
    await queryRunner.query(`DROP TABLE "tasks"`);
    await queryRunner.query(`DROP TYPE "public"."task_priority"`);
    await queryRunner.query(`DROP TYPE "public"."task_status"`);
  }
}
