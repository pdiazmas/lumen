ALTER TABLE "moderation"."cases" ADD COLUMN "held_revision" integer;--> statement-breakpoint
ALTER TABLE "moderation"."notices" ADD COLUMN "answering_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "moderation"."reports" ADD COLUMN "quote" text;