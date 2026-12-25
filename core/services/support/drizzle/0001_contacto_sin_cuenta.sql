ALTER TABLE "support"."cases" ALTER COLUMN "account_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "support"."cases" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "support"."cases" ADD COLUMN "language" text;--> statement-breakpoint
CREATE INDEX "cases_contact" ON "support"."cases" USING btree ("contact_email");