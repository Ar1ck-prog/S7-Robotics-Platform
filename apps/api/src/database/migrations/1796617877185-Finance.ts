import { MigrationInterface, QueryRunner } from 'typeorm';

export class Finance1796617877185 implements MigrationInterface {
  name = 'Finance1796617877185';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."tariff_type" AS ENUM('monthly', 'per_lesson', 'package')`);
    await queryRunner.query(
      `CREATE TABLE "tariffs" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(120) NOT NULL, "course_id" uuid, "type" "public"."tariff_type" NOT NULL, "price" bigint NOT NULL, "lessons_per_period" integer NOT NULL DEFAULT '8', "description" text, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_7f32baf8d8b4bb0cf4d7ac97741" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE TYPE "public"."discount_kind" AS ENUM('percent', 'amount')`);
    await queryRunner.query(`CREATE TYPE "public"."discount_reason" AS ENUM('sibling', 'large_family', 'individual', 'promo', 'other')`);
    await queryRunner.query(
      `CREATE TABLE "discounts" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(120) NOT NULL, "kind" "public"."discount_kind" NOT NULL, "value" bigint NOT NULL, "reason" "public"."discount_reason" NOT NULL DEFAULT 'other', "valid_to" date, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_66c522004212dc814d6e2f14ecc" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "contract_templates" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(120) NOT NULL, "body" text NOT NULL, "is_default" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_59af2fd9eadd293fe10fdb2c702" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE TYPE "public"."contract_status" AS ENUM('draft', 'active', 'terminated', 'expired')`);
    await queryRunner.query(
      `CREATE TABLE "contracts" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "number" character varying(40) NOT NULL, "parent_id" uuid NOT NULL, "student_id" uuid NOT NULL, "tariff_id" uuid NOT NULL, "discount_id" uuid, "template_id" uuid, "group_id" uuid, "start_date" date NOT NULL, "end_date" date, "status" "public"."contract_status" NOT NULL DEFAULT 'draft', "payment_day" integer, "pdf_key" character varying(400), "scan_key" character varying(400), "signed_at" date, "terminated_at" date, "termination_reason" text, "notes" text, "expiry_notified_at" TIMESTAMP WITH TIME ZONE, "created_by_id" uuid, CONSTRAINT "PK_2c7b8f3a7b1acdd49497d83d0fb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_7f9a578e633d6521bcc2d9cc8c" ON "contracts" ("number") `);
    await queryRunner.query(`CREATE INDEX "IDX_498b4b9a3cbdda084ce8e6d417" ON "contracts" ("parent_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_3547a0dd7886dc47f8577df7ca" ON "contracts" ("student_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_78fd0b9f9cbfc7869ca4d9f5e3" ON "contracts" ("status") `);
    await queryRunner.query(`CREATE TYPE "public"."invoice_status" AS ENUM('unpaid', 'partial', 'paid', 'overdue', 'cancelled')`);
    await queryRunner.query(
      `CREATE TABLE "invoices" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "contract_id" uuid NOT NULL, "parent_id" uuid NOT NULL, "student_id" uuid NOT NULL, "period" date NOT NULL, "amount" bigint NOT NULL, "paid_amount" bigint NOT NULL DEFAULT '0', "due_date" date NOT NULL, "status" "public"."invoice_status" NOT NULL DEFAULT 'unpaid', "breakdown" jsonb NOT NULL, "overdue_notified_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_668cef7c22a427fd822cc1be3ce" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_14781c2ffe0de33f4fe866bf0c" ON "invoices" ("parent_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_0a19069218ffe36a4e4b41c487" ON "invoices" ("student_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_cfc485690cef0e71cd8a75ac0c" ON "invoices" ("period") `);
    await queryRunner.query(`CREATE INDEX "IDX_ac0f09364e3701d9ed35435288" ON "invoices" ("status") `);
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_b558d79c0894750fabadf91c4c" ON "invoices" ("contract_id", "period") WHERE deleted_at IS NULL`);
    await queryRunner.query(
      `CREATE TABLE "payments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "invoice_id" uuid NOT NULL, "parent_id" uuid NOT NULL, "amount" bigint NOT NULL, "method" character varying(40) NOT NULL, "paid_at" date NOT NULL, "comment" text, "created_by_id" uuid, CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_563a5e248518c623eebd987d43" ON "payments" ("invoice_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_adc5c26c01e062c1553d7e1e5c" ON "payments" ("parent_id") `);
    await queryRunner.query(
      `CREATE TYPE "public"."recalc_reason" AS ENUM('excused_absence', 'center_cancel', 'unexcused_absence', 'mid_month', 'transfer', 'manual')`,
    );
    await queryRunner.query(
      `CREATE TABLE "recalculations" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "contract_id" uuid NOT NULL, "invoice_id" uuid, "reason" "public"."recalc_reason" NOT NULL, "amount" bigint NOT NULL, "formula" text NOT NULL, "comment" text, "lesson_id" uuid, "auto" boolean NOT NULL DEFAULT false, "created_by_id" uuid, CONSTRAINT "PK_33eeb8d8e2e53643b82b2b12628" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_ccbdfbbad50bbc0fba939a405a" ON "recalculations" ("contract_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_1b911c92285215723c3ebe13c1" ON "recalculations" ("invoice_id") `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_f4f605cb1fc4a71ba821d97821" ON "recalculations" ("contract_id", "lesson_id", "reason") WHERE lesson_id IS NOT NULL AND deleted_at IS NULL`,
    );
    await queryRunner.query(`CREATE TYPE "public"."reminder_kind" AS ENUM('auto', 'overdue', 'manual')`);
    await queryRunner.query(`CREATE TYPE "public"."reminder_status" AS ENUM('pending', 'sent', 'cancelled')`);
    await queryRunner.query(
      `CREATE TABLE "payment_reminders" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "invoice_id" uuid, "parent_id" uuid NOT NULL, "remind_at" TIMESTAMP WITH TIME ZONE NOT NULL, "kind" "public"."reminder_kind" NOT NULL DEFAULT 'auto', "text" text, "status" "public"."reminder_status" NOT NULL DEFAULT 'pending', "sent_at" TIMESTAMP WITH TIME ZONE, "created_by_id" uuid, CONSTRAINT "PK_5c1272d94421ceb846bd5316f2b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_65a086f03b11b16d4aabbb42c8" ON "payment_reminders" ("invoice_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_c026a17e083915fc5dd388a875" ON "payment_reminders" ("parent_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_ed55475ffccad0e10ab9c1c41b" ON "payment_reminders" ("remind_at") `);
    await queryRunner.query(`CREATE INDEX "IDX_841cf0c4e72f4742d48c510207" ON "payment_reminders" ("status") `);
    await queryRunner.query(`CREATE TYPE "public"."pay_scheme_type" AS ENUM('per_lesson', 'per_student', 'salary', 'percent')`);
    await queryRunner.query(
      `CREATE TABLE "mentor_pay_schemes" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "mentor_id" uuid NOT NULL, "type" "public"."pay_scheme_type" NOT NULL, "rate" bigint NOT NULL, "comment" text, CONSTRAINT "PK_b868bb88e137b9ca8198be09bd6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_f3725fb98f2c6be9251edec50f" ON "mentor_pay_schemes" ("mentor_id") WHERE deleted_at IS NULL`);
    await queryRunner.query(`CREATE TYPE "public"."payroll_status" AS ENUM('draft', 'approved', 'paid')`);
    await queryRunner.query(
      `CREATE TABLE "mentor_payrolls" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "mentor_id" uuid NOT NULL, "period" date NOT NULL, "lessons" integer NOT NULL DEFAULT '0', "students" integer NOT NULL DEFAULT '0', "revenue" bigint NOT NULL DEFAULT '0', "base" bigint NOT NULL DEFAULT '0', "bonus" bigint NOT NULL DEFAULT '0', "deduction" bigint NOT NULL DEFAULT '0', "total" bigint NOT NULL DEFAULT '0', "breakdown" jsonb NOT NULL DEFAULT '{}', "status" "public"."payroll_status" NOT NULL DEFAULT 'draft', "comment" text, "approved_at" TIMESTAMP WITH TIME ZONE, "paid_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_fbabf736e3c20bf5857cc9b3e63" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_b2d47470da6146f3e0f99ce78c" ON "mentor_payrolls" ("period") `);
    await queryRunner.query(`CREATE INDEX "IDX_ab86a4f2306c46cb6aafb127cd" ON "mentor_payrolls" ("status") `);
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_1ad7bcc40ef94838100982accc" ON "mentor_payrolls" ("mentor_id", "period") WHERE deleted_at IS NULL`);
    await queryRunner.query(
      `CREATE TABLE "expenses" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "category" character varying(60) NOT NULL, "amount" bigint NOT NULL, "date" date NOT NULL, "comment" text, "created_by_id" uuid, CONSTRAINT "PK_94c3ceb17e3140abc9282c20610" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_e069bf5f4d4aaab62a84f24ca4" ON "expenses" ("category") `);
    await queryRunner.query(`CREATE INDEX "IDX_280137355ed0f561f9aee0ac2c" ON "expenses" ("date") `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_280137355ed0f561f9aee0ac2c"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_e069bf5f4d4aaab62a84f24ca4"`);
    await queryRunner.query(`DROP TABLE "expenses"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_1ad7bcc40ef94838100982accc"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ab86a4f2306c46cb6aafb127cd"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b2d47470da6146f3e0f99ce78c"`);
    await queryRunner.query(`DROP TABLE "mentor_payrolls"`);
    await queryRunner.query(`DROP TYPE "public"."payroll_status"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_f3725fb98f2c6be9251edec50f"`);
    await queryRunner.query(`DROP TABLE "mentor_pay_schemes"`);
    await queryRunner.query(`DROP TYPE "public"."pay_scheme_type"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_841cf0c4e72f4742d48c510207"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ed55475ffccad0e10ab9c1c41b"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_c026a17e083915fc5dd388a875"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_65a086f03b11b16d4aabbb42c8"`);
    await queryRunner.query(`DROP TABLE "payment_reminders"`);
    await queryRunner.query(`DROP TYPE "public"."reminder_status"`);
    await queryRunner.query(`DROP TYPE "public"."reminder_kind"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_f4f605cb1fc4a71ba821d97821"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_1b911c92285215723c3ebe13c1"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ccbdfbbad50bbc0fba939a405a"`);
    await queryRunner.query(`DROP TABLE "recalculations"`);
    await queryRunner.query(`DROP TYPE "public"."recalc_reason"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_adc5c26c01e062c1553d7e1e5c"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_563a5e248518c623eebd987d43"`);
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b558d79c0894750fabadf91c4c"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ac0f09364e3701d9ed35435288"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_cfc485690cef0e71cd8a75ac0c"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_0a19069218ffe36a4e4b41c487"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_14781c2ffe0de33f4fe866bf0c"`);
    await queryRunner.query(`DROP TABLE "invoices"`);
    await queryRunner.query(`DROP TYPE "public"."invoice_status"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_78fd0b9f9cbfc7869ca4d9f5e3"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_3547a0dd7886dc47f8577df7ca"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_498b4b9a3cbdda084ce8e6d417"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_7f9a578e633d6521bcc2d9cc8c"`);
    await queryRunner.query(`DROP TABLE "contracts"`);
    await queryRunner.query(`DROP TYPE "public"."contract_status"`);
    await queryRunner.query(`DROP TABLE "contract_templates"`);
    await queryRunner.query(`DROP TABLE "discounts"`);
    await queryRunner.query(`DROP TYPE "public"."discount_reason"`);
    await queryRunner.query(`DROP TYPE "public"."discount_kind"`);
    await queryRunner.query(`DROP TABLE "tariffs"`);
    await queryRunner.query(`DROP TYPE "public"."tariff_type"`);
  }
}
