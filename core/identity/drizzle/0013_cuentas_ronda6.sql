ALTER TABLE "identity"."accounts" ADD COLUMN "renames" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."accounts" ADD COLUMN "renames_since" timestamp with time zone;