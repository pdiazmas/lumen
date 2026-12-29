DROP TABLE "identity"."push_links" CASCADE;--> statement-breakpoint
ALTER TABLE "identity"."push_tokens" ADD COLUMN "kind" text DEFAULT 'apple' NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."push_tokens" ADD COLUMN "waiting" jsonb;