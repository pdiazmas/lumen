ALTER TABLE "moderation"."cases" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "moderation"."cases" ADD COLUMN "joined_to" uuid;--> statement-breakpoint
ALTER TABLE "moderation"."cases" ADD COLUMN "joined_at" timestamp with time zone;