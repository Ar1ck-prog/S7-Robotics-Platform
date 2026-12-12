import { MigrationInterface, QueryRunner } from 'typeorm';

/** External WhatsApp dialogues, AI administrator settings and public knowledge base. Additive only. */
export class WhatsAppConversations1797100000000 implements MigrationInterface {
  name = 'WhatsAppConversations1797100000000';

  async up(q: QueryRunner): Promise<void> {
    const base = `"id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE`;
    await q.query(`CREATE TYPE "public"."wa_conversation_mode" AS ENUM('auto', 'approval', 'manual')`);
    await q.query(`CREATE TYPE "public"."wa_message_direction" AS ENUM('in', 'out')`);
    await q.query(`CREATE TYPE "public"."wa_message_author" AS ENUM('customer', 'ai', 'admin', 'system')`);
    await q.query(
      `CREATE TYPE "public"."wa_message_status" AS ENUM('received', 'draft', 'queued', 'sending', 'accepted', 'sent', 'delivered', 'read', 'failed', 'cancelled')`,
    );
    await q.query(
      `CREATE TYPE "public"."wa_knowledge_kind" AS ENUM('direction', 'methodology', 'age', 'price', 'schedule', 'address', 'contact', 'faq', 'other')`,
    );

    await q.query(`CREATE TABLE "wa_conversations" (${base},
      "wa_id" character varying(32) NOT NULL, "phone" character varying(20) NOT NULL, "profile_name" character varying(160),
      "mode" "public"."wa_conversation_mode" NOT NULL DEFAULT 'approval', "mode_revision" integer NOT NULL DEFAULT 0,
      "archived" boolean NOT NULL DEFAULT false, "needs_human" boolean NOT NULL DEFAULT false, "handoff_reason" character varying(200),
      "last_inbound_at" TIMESTAMP WITH TIME ZONE, "last_message_at" TIMESTAMP WITH TIME ZONE, "last_message_preview" character varying(200),
      "unread_count" integer NOT NULL DEFAULT 0, "language" character varying(8),
      "lead_id" uuid, "assigned_to_id" uuid,
      CONSTRAINT "PK_wa_conversations" PRIMARY KEY ("id"),
      CONSTRAINT "FK_wa_conversations_lead" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL,
      CONSTRAINT "FK_wa_conversations_assigned" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL)`);
    await q.query(`CREATE UNIQUE INDEX "uq_wa_conversations_wa_id" ON "wa_conversations" ("wa_id") WHERE deleted_at IS NULL`);
    await q.query(`CREATE INDEX "idx_wa_conversations_last_message" ON "wa_conversations" ("last_message_at")`);

    await q.query(`CREATE TABLE "wa_messages" (${base},
      "conversation_id" uuid NOT NULL, "direction" "public"."wa_message_direction" NOT NULL, "author" "public"."wa_message_author" NOT NULL,
      "author_user_id" uuid, "wamid" character varying(160), "type" character varying(24) NOT NULL, "body" text, "media" jsonb, "template" jsonb,
      "status" "public"."wa_message_status" NOT NULL, "mode_revision" integer, "approved_by_id" uuid, "approved_at" TIMESTAMP WITH TIME ZONE,
      "attempts" integer NOT NULL DEFAULT 0, "error_code" character varying(40), "error_message" character varying(300),
      "sent_at" TIMESTAMP WITH TIME ZONE, "delivered_at" TIMESTAMP WITH TIME ZONE, "read_at" TIMESTAMP WITH TIME ZONE, "ai_meta" jsonb,
      CONSTRAINT "PK_wa_messages" PRIMARY KEY ("id"),
      CONSTRAINT "FK_wa_messages_conversation" FOREIGN KEY ("conversation_id") REFERENCES "wa_conversations"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_wa_messages_author_user" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
      CONSTRAINT "FK_wa_messages_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL)`);
    await q.query(`CREATE UNIQUE INDEX "uq_wa_messages_wamid" ON "wa_messages" ("wamid") WHERE wamid IS NOT NULL`);
    await q.query(`CREATE INDEX "idx_wa_messages_conversation_created" ON "wa_messages" ("conversation_id", "created_at")`);
    await q.query(`CREATE INDEX "idx_wa_messages_status" ON "wa_messages" ("status")`);

    await q.query(`CREATE TABLE "wa_ai_settings" (${base},
      "ai_enabled" boolean NOT NULL DEFAULT false, "auto_send_enabled" boolean NOT NULL DEFAULT false,
      "default_mode" "public"."wa_conversation_mode" NOT NULL DEFAULT 'approval', "model" character varying(80) NOT NULL DEFAULT 'deepseek-chat',
      "persona" text, "publish_catalog" boolean NOT NULL DEFAULT true, "create_leads" boolean NOT NULL DEFAULT true,
      "daily_budget_usd" numeric(10,2) NOT NULL DEFAULT 1, "max_replies_per_hour" integer NOT NULL DEFAULT 6, "retention_days" integer NOT NULL DEFAULT 180,
      CONSTRAINT "PK_wa_ai_settings" PRIMARY KEY ("id"))`);

    await q.query(`CREATE TABLE "wa_knowledge_items" (${base},
      "kind" "public"."wa_knowledge_kind" NOT NULL, "title" character varying(160) NOT NULL, "content" text NOT NULL,
      "lang" character varying(8) NOT NULL DEFAULT 'any', "published" boolean NOT NULL DEFAULT true, "sort" integer NOT NULL DEFAULT 0, "updated_by_id" uuid,
      CONSTRAINT "PK_wa_knowledge_items" PRIMARY KEY ("id"))`);

    // outbox recovery scans unprocessed events
    await q.query(`CREATE INDEX "idx_whatsapp_webhook_events_unprocessed" ON "whatsapp_webhook_events" ("created_at") WHERE processed_at IS NULL`);
    await q.query(`ALTER TABLE "whatsapp_webhook_events" ADD "attempts" integer NOT NULL DEFAULT 0`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "whatsapp_webhook_events" DROP COLUMN "attempts"`);
    await q.query(`DROP INDEX "public"."idx_whatsapp_webhook_events_unprocessed"`);
    await q.query(`DROP TABLE "wa_knowledge_items"`);
    await q.query(`DROP TABLE "wa_ai_settings"`);
    await q.query(`DROP TABLE "wa_messages"`);
    await q.query(`DROP TABLE "wa_conversations"`);
    await q.query(`DROP TYPE "public"."wa_knowledge_kind"`);
    await q.query(`DROP TYPE "public"."wa_message_status"`);
    await q.query(`DROP TYPE "public"."wa_message_author"`);
    await q.query(`DROP TYPE "public"."wa_message_direction"`);
    await q.query(`DROP TYPE "public"."wa_conversation_mode"`);
  }
}
