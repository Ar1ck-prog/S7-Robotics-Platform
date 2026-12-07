import { MigrationInterface, QueryRunner } from 'typeorm';

export class AuthCodesLeads1796611836095 implements MigrationInterface {
  name = 'AuthCodesLeads1796611836095';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."lead_status" AS ENUM('new', 'contacted', 'trial', 'contract', 'rejected')`);
    await queryRunner.query(
      `CREATE TABLE "leads" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(160) NOT NULL, "phone" character varying(20) NOT NULL, "child_name" character varying(160), "child_age" smallint, "source" character varying(60) NOT NULL DEFAULT 'Другое', "status" "public"."lead_status" NOT NULL DEFAULT 'new', "responsible_id" uuid, "comment" text, "course_id" uuid, "trial_lesson_id" uuid, "user_id" uuid, "student_id" uuid, "reject_reason" character varying(300), "status_changed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_cd102ed7a9a4ca7d4d8bfeba406" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_42ebb4366d014febbcfdef39e3" ON "leads" ("phone") `);
    await queryRunner.query(`CREATE INDEX "IDX_b2bc3f73a0d56ee8f5ba732200" ON "leads" ("status", "created_at") `);
    await queryRunner.query(`CREATE TYPE "public"."otp_purpose" AS ENUM('login', 'register')`);
    await queryRunner.query(
      `CREATE TABLE "otp_codes" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "phone" character varying(20) NOT NULL, "purpose" "public"."otp_purpose" NOT NULL, "code_hash" character varying(64) NOT NULL, "attempts" smallint NOT NULL DEFAULT '0', "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "consumed_at" TIMESTAMP WITH TIME ZONE, "channel" character varying(20) NOT NULL, "ip" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9d0487965ac1837d57fec4d6a26" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_50984a8317bf8ebf0abe338409" ON "otp_codes" ("phone", "created_at") `);
    await queryRunner.query(`ALTER TABLE "users" ADD "telegram_chat_id" character varying(32)`);
    await queryRunner.query(
      `ALTER TABLE "leads" ADD CONSTRAINT "FK_18dc525296ef8cae2f2a3c00d75" FOREIGN KEY ("responsible_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "leads" DROP CONSTRAINT "FK_18dc525296ef8cae2f2a3c00d75"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "telegram_chat_id"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_50984a8317bf8ebf0abe338409"`);
    await queryRunner.query(`DROP TABLE "otp_codes"`);
    await queryRunner.query(`DROP TYPE "public"."otp_purpose"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b2bc3f73a0d56ee8f5ba732200"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_42ebb4366d014febbcfdef39e3"`);
    await queryRunner.query(`DROP TABLE "leads"`);
    await queryRunner.query(`DROP TYPE "public"."lead_status"`);
  }
}
