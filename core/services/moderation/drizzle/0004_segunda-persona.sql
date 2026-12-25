ALTER TABLE "moderation"."cases" ADD COLUMN "held_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "moderation"."decisions" ADD COLUMN "approved_by" uuid;