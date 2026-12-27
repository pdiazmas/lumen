ALTER TABLE "trabajo"."applications" ADD COLUMN "discarded_as" jsonb;--> statement-breakpoint
ALTER TABLE "trabajo"."jobs" ADD COLUMN "renewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trabajo"."reports" ADD COLUMN "settled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "trabajo"."applications" SET "discarded_as" = jsonb_build_object('name', "profiles"."data"->>'name', 'headline', "profiles"."data"->>'headline') FROM "trabajo"."profiles" WHERE "profiles"."account_id" = "applications"."candidate_id" AND "applications"."status" = 'descartada' AND "applications"."withdrawn_at" IS NULL;--> statement-breakpoint
UPDATE "trabajo"."reports" SET "settled" = true FROM "trabajo"."jobs" WHERE "jobs"."id" = "reports"."job_id" AND "jobs"."reviewed_at" IS NOT NULL;
