import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds branch-scoped administrators without changing existing ADMIN accounts or data. */
export class MultibranchRbac1798000000000000 implements MigrationInterface {
  name = 'MultibranchRbac1798000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN'`);
    await queryRunner.query(`ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'BRANCH_ADMIN'`);
    await queryRunner.query(`
      CREATE TABLE "user_branches" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "user_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
                CONSTRAINT "PK_user_branches" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_branches_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_branches_branch" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_user_branches_user_branch" ON "user_branches" ("user_id", "branch_id") WHERE deleted_at IS NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_user_branches_user" ON "user_branches" ("user_id") WHERE deleted_at IS NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_user_branches_branch" ON "user_branches" ("branch_id") WHERE deleted_at IS NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_user_branches_branch"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_user_branches_user"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "uq_user_branches_user_branch"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "user_branches"`);
    // PostgreSQL cannot safely remove enum values; leaving them is intentional and reversible at schema level.
  }
}
