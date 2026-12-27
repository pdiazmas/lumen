ALTER TABLE "identity"."second_factors" ADD COLUMN "failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."second_factors" ADD COLUMN "retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "identity"."verifications" ADD COLUMN "purpose" text DEFAULT 'identity' NOT NULL;