ALTER TABLE "trabajo"."activity" ADD COLUMN "changed" jsonb;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "company_name" text;--> statement-breakpoint
UPDATE "trabajo"."contracts" SET "company_name" = "companies"."name" FROM "trabajo"."companies" WHERE "companies"."id" = "contracts"."company_id";--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ALTER COLUMN "company_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD COLUMN "paying_at" timestamp with time zone;