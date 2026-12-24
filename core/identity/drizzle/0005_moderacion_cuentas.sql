ALTER TABLE "identity"."accounts" ADD COLUMN "moderation" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."accounts" ADD COLUMN "moderated_at" timestamp with time zone;