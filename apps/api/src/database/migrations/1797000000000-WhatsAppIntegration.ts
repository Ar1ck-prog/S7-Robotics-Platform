import { MigrationInterface, QueryRunner } from "typeorm";

export class WhatsAppIntegration1797000000000 implements MigrationInterface {
  name = "WhatsAppIntegration1797000000000";
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "whatsapp_integrations" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "active" boolean NOT NULL DEFAULT true, "enabled" boolean NOT NULL DEFAULT false, "phone_number_id" character varying(120), "business_account_id" character varying(120), "graph_version" character varying(24) NOT NULL DEFAULT 'v27.0', "access_token_ciphertext" text, "access_token_iv" character varying(64), "access_token_tag" character varying(64), "app_secret_ciphertext" text, "app_secret_iv" character varying(64), "app_secret_tag" character varying(64), "verify_token_ciphertext" text, "verify_token_iv" character varying(64), "verify_token_tag" character varying(64), "last_checked_at" TIMESTAMP WITH TIME ZONE, "last_error" character varying(300), CONSTRAINT "PK_whatsapp_integrations" PRIMARY KEY ("id"))`);
    await q.query(`CREATE UNIQUE INDEX "uq_whatsapp_integrations_active" ON "whatsapp_integrations" ("active") WHERE active = true AND deleted_at IS NULL`);
    await q.query(`CREATE TABLE "whatsapp_webhook_events" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "event_key" character varying(220) NOT NULL, "event_type" character varying(80) NOT NULL, "payload" jsonb NOT NULL, "processed_at" TIMESTAMP WITH TIME ZONE, "processing_error" character varying(300), CONSTRAINT "PK_whatsapp_webhook_events" PRIMARY KEY ("id"))`);
    await q.query(`CREATE UNIQUE INDEX "uq_whatsapp_webhook_events_key" ON "whatsapp_webhook_events" ("event_key")`);
  }
  async down(q: QueryRunner): Promise<void> { await q.query(`DROP TABLE "whatsapp_webhook_events"`); await q.query(`DROP TABLE "whatsapp_integrations"`); }
}
