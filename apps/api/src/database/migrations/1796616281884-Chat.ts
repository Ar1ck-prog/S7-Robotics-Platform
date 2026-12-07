import { MigrationInterface, QueryRunner } from 'typeorm';

export class Chat1796616281884 implements MigrationInterface {
  name = 'Chat1796616281884';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."chat_thread_kind" AS ENUM('mentor', 'admin')`);
    await queryRunner.query(
      `CREATE TABLE "chat_threads" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "kind" "public"."chat_thread_kind" NOT NULL, "parent_id" uuid NOT NULL, "mentor_id" uuid, "student_id" uuid, "last_message_at" TIMESTAMP WITH TIME ZONE, "last_message_preview" character varying(160), "last_author_id" uuid, CONSTRAINT "PK_973a81c0adb9b18a5ea3ef95bf8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_5367066134d85111d4f9aeda81" ON "chat_threads" ("last_message_at") `);
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_0873a03466f2c6b3c9b20d3808" ON "chat_threads" ("parent_id") WHERE kind = 'admin' AND deleted_at IS NULL`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_b26def789c59029a985ccf1e01" ON "chat_threads" ("parent_id", "mentor_id", "student_id") WHERE kind = 'mentor' AND deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "chat_participants" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "thread_id" uuid NOT NULL, "user_id" uuid NOT NULL, "last_read_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ebf68c52a2b4dceb777672b782d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_b4129b3e21906ca57b503a1d83" ON "chat_participants" ("user_id") `);
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_b46e6a193e229c2be16e843450" ON "chat_participants" ("thread_id", "user_id") `);
    await queryRunner.query(
      `CREATE TABLE "messages" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "thread_id" uuid NOT NULL, "author_id" uuid NOT NULL, "text" text NOT NULL DEFAULT '', "attachments" jsonb NOT NULL DEFAULT '[]', CONSTRAINT "PK_18325f38ae6de43878487eff986" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_bff178e7122a6244d8e760c72d" ON "messages" ("thread_id", "created_at") `);
    await queryRunner.query(
      `ALTER TABLE "chat_threads" ADD CONSTRAINT "FK_chat_threads_parent" FOREIGN KEY ("parent_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_participants" ADD CONSTRAINT "FK_chat_participants_thread" FOREIGN KEY ("thread_id") REFERENCES "chat_threads"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" ADD CONSTRAINT "FK_messages_thread" FOREIGN KEY ("thread_id") REFERENCES "chat_threads"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" ADD CONSTRAINT "FK_messages_author" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "messages" DROP CONSTRAINT "FK_messages_author"`);
    await queryRunner.query(`ALTER TABLE "messages" DROP CONSTRAINT "FK_messages_thread"`);
    await queryRunner.query(`ALTER TABLE "chat_participants" DROP CONSTRAINT "FK_chat_participants_thread"`);
    await queryRunner.query(`ALTER TABLE "chat_threads" DROP CONSTRAINT "FK_chat_threads_parent"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_bff178e7122a6244d8e760c72d"`);
    await queryRunner.query(`DROP TABLE "messages"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b46e6a193e229c2be16e843450"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b4129b3e21906ca57b503a1d83"`);
    await queryRunner.query(`DROP TABLE "chat_participants"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b26def789c59029a985ccf1e01"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_0873a03466f2c6b3c9b20d3808"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_5367066134d85111d4f9aeda81"`);
    await queryRunner.query(`DROP TABLE "chat_threads"`);
    await queryRunner.query(`DROP TYPE "public"."chat_thread_kind"`);
  }
}
