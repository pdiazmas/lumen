ALTER TABLE "trabajo"."applications" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "shift_plan" jsonb;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "release_asked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trabajo"."jobs" ADD COLUMN "shift_plan" jsonb;