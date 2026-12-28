ALTER TABLE "trabajo"."contracts" ADD COLUMN "worked_hours" integer;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "asked_hours" integer;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "asked_hours_by" text;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "asked_hours_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trabajo"."members" ADD COLUMN "offered_at" timestamp with time zone;