ALTER TABLE "citas"."reports" ALTER COLUMN "reporter_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."reports" ALTER COLUMN "target_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."reports" ALTER COLUMN "evidence" DROP NOT NULL;