ALTER TABLE "social"."ads" ADD COLUMN "past_views" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."ads" ADD COLUMN "past_opens" integer DEFAULT 0 NOT NULL;