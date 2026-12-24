DROP INDEX "trabajo"."contracts_application_idx";--> statement-breakpoint
ALTER TABLE "trabajo"."activity" ADD COLUMN "subject_id" uuid;--> statement-breakpoint
ALTER TABLE "trabajo"."applications" ADD COLUMN "responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "payment_by" uuid;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "payment_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "cancelled_by" text;--> statement-breakpoint
ALTER TABLE "trabajo"."members" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "trabajo"."members" ADD COLUMN "invited_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "contracts_application_live_idx" ON "trabajo"."contracts" USING btree ("application_id") WHERE "trabajo"."contracts"."cancelled_at" is null;--> statement-breakpoint
CREATE INDEX "contracts_job_idx" ON "trabajo"."contracts" USING btree ("job_id","worker_id");