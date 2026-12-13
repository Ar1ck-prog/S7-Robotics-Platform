import { MigrationInterface, QueryRunner } from 'typeorm';

export class AiProviderConfigs1796900000000 implements MigrationInterface {
  name = 'AiProviderConfigs1796900000000';
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."ai_provider" AS ENUM('anthropic', 'deepseek')`);
    await queryRunner.query(`CREATE TABLE "ai_provider_configs" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "provider" "public"."ai_provider" NOT NULL, "model" character varying(120), "enabled" boolean NOT NULL DEFAULT false, "secret_ciphertext" text, "secret_iv" character varying(64), "secret_tag" character varying(64), "secret_version" smallint NOT NULL DEFAULT 1, "last_checked_at" TIMESTAMP WITH TIME ZONE, "last_error" character varying(300), CONSTRAINT "PK_ai_provider_configs" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_ai_provider_configs_provider" ON "ai_provider_configs" ("provider") WHERE deleted_at IS NULL`);
    await queryRunner.query(`CREATE TABLE "ai_usage" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "provider" "public"."ai_provider" NOT NULL, "model" character varying(120), "operation" character varying(80) NOT NULL, "input_tokens" integer NOT NULL DEFAULT 0, "output_tokens" integer NOT NULL DEFAULT 0, "estimated_cost_usd" numeric(12,6) NOT NULL DEFAULT 0, "succeeded" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ai_usage" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_ai_usage_provider_created_at" ON "ai_usage" ("provider", "created_at")`);
  }
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."idx_ai_usage_provider_created_at"`);
    await queryRunner.query(`DROP TABLE "ai_usage"`);
    await queryRunner.query(`DROP INDEX "public"."uq_ai_provider_configs_provider"`);
    await queryRunner.query(`DROP TABLE "ai_provider_configs"`);
    await queryRunner.query(`DROP TYPE "public"."ai_provider"`);
  }
}
