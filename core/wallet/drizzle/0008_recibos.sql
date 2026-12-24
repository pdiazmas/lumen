CREATE TABLE "wallet"."mandates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"creditor" text NOT NULL,
	"allowed" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "mandates_owner_creditor_idx" ON "wallet"."mandates" USING btree ("owner_id","creditor");