ALTER TABLE "social"."events" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."mentions" ADD COLUMN "untagged" boolean DEFAULT false NOT NULL;