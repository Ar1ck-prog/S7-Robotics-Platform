import { MigrationInterface, QueryRunner } from 'typeorm';

/** Tables the AI data tools read. The optional SELECT-only role gets exactly these. */
export const AI_READABLE_TABLES = [
  'students',
  'parent_students',
  'groups',
  'group_enrollments',
  'courses',
  'programs',
  'methodology_lessons',
  'skills',
  'lessons',
  'attendance',
  'lesson_feedback',
  'branches',
  'tariffs',
  'invoices',
  'payments',
  'contracts',
  'expenses',
  'mentor_payrolls',
  'inventory_items',
  'leads',
  'tasks',
  'wa_knowledge_items',
];

/**
 * AI Data Access: profiles, per-category permissions, global switches, access log.
 * Additionally (best effort): PostgreSQL role `s7_ai_reader` with SELECT on the readable tables only.
 * AI tool queries switch to it with SET LOCAL ROLE, so even a bug in a tool cannot write. Managed databases that
 * do not allow CREATE ROLE simply skip this step; the READ ONLY transaction still applies.
 */
export class AiDataAccess1797200000000 implements MigrationInterface {
  name = 'AiDataAccess1797200000000';

  async up(q: QueryRunner): Promise<void> {
    const base = `"id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE`;
    await q.query(`CREATE TABLE "ai_profile_settings" (${base},
      "profile" character varying(24) NOT NULL, "enabled" boolean NOT NULL DEFAULT true, "data_access_enabled" boolean NOT NULL DEFAULT true,
      "provider" character varying(24) NOT NULL DEFAULT 'deepseek', "model" character varying(80), "system_prompt" text,
      "language" character varying(8) NOT NULL DEFAULT 'auto', "style" character varying(16) NOT NULL DEFAULT 'friendly',
      "max_answer_tokens" integer NOT NULL DEFAULT 800, "max_records" integer NOT NULL DEFAULT 20, "max_tool_calls" integer NOT NULL DEFAULT 6,
      "daily_request_limit" integer NOT NULL DEFAULT 100, "daily_budget_usd" numeric(10,2) NOT NULL DEFAULT 2, "allowed_tools" jsonb,
      CONSTRAINT "PK_ai_profile_settings" PRIMARY KEY ("id"),
      CONSTRAINT "CHK_ai_profile_settings_profile" CHECK (profile IN ('internal_admin','mentor','parent','whatsapp')))`);
    await q.query(`CREATE UNIQUE INDEX "uq_ai_profile_settings_profile" ON "ai_profile_settings" ("profile") WHERE deleted_at IS NULL`);
    await q.query(`CREATE TABLE "ai_data_permissions" (${base},
      "profile" character varying(24) NOT NULL, "category" character varying(32) NOT NULL, "level" character varying(16) NOT NULL,
      CONSTRAINT "PK_ai_data_permissions" PRIMARY KEY ("id"),
      CONSTRAINT "CHK_ai_data_permissions_level" CHECK (level IN ('no_access','aggregated','read_limited','read_full')))`);
    await q.query(`CREATE UNIQUE INDEX "uq_ai_data_permissions" ON "ai_data_permissions" ("profile", "category")`);
    await q.query(`CREATE TABLE "ai_global_settings" (${base},
      "ai_enabled" boolean NOT NULL DEFAULT true, "data_access_enabled" boolean NOT NULL DEFAULT true,
      CONSTRAINT "PK_ai_global_settings" PRIMARY KEY ("id"))`);
    await q.query(`CREATE TABLE "ai_data_access_log" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "profile" character varying(24) NOT NULL, "user_id" uuid, "source" character varying(16) NOT NULL, "tool" character varying(64) NOT NULL,
      "category" character varying(32), "level" character varying(16), "records" integer NOT NULL DEFAULT 0, "allowed" boolean NOT NULL,
      "reason" character varying(200), "duration_ms" integer NOT NULL DEFAULT 0, "args" jsonb, "request_id" uuid,
      CONSTRAINT "PK_ai_data_access_log" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "idx_ai_data_access_log_created" ON "ai_data_access_log" ("created_at")`);
    await q.query(`CREATE INDEX "idx_ai_data_access_log_user_day" ON "ai_data_access_log" ("user_id", "created_at") WHERE tool = '__request__'`);

    // best effort: a SELECT-only role for AI queries (needs CREATEROLE; skipped quietly where not allowed)
    const tables = AI_READABLE_TABLES.map((t) => `"${t}"`).join(', ');
    await q.query(`DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 's7_ai_reader') THEN
          CREATE ROLE s7_ai_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
        END IF;
        REVOKE ALL ON ALL TABLES IN SCHEMA public FROM s7_ai_reader;
        GRANT USAGE ON SCHEMA public TO s7_ai_reader;
        GRANT SELECT ON ${tables} TO s7_ai_reader;
        -- users: only non-secret columns (no password hash, login counters, telegram id)
        GRANT SELECT (id, role, full_name, phone, status, position, deleted_at) ON "users" TO s7_ai_reader;
        EXECUTE format('GRANT s7_ai_reader TO %I', current_user);
      EXCEPTION WHEN insufficient_privilege OR feature_not_supported THEN
        RAISE NOTICE 's7_ai_reader role not created: %', SQLERRM;
      END $$`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "ai_data_access_log"`);
    await q.query(`DROP TABLE "ai_global_settings"`);
    await q.query(`DROP TABLE "ai_data_permissions"`);
    await q.query(`DROP TABLE "ai_profile_settings"`);
    await q.query(`DO $$ BEGIN
        REVOKE ALL ON ALL TABLES IN SCHEMA public FROM s7_ai_reader;
        REVOKE USAGE ON SCHEMA public FROM s7_ai_reader;
      EXCEPTION WHEN undefined_object OR insufficient_privilege THEN NULL; END $$`);
  }
}
