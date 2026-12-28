CREATE TABLE "wallet"."budgets" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"limit_cents" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet"."sepa_transfers" (
	"transfer_id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"iban" text NOT NULL,
	"beneficiary" text NOT NULL,
	"concept" text NOT NULL,
	"instant" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet"."splits" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"concept" text NOT NULL,
	"total_cents" integer NOT NULL,
	"share_cents" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wallet"."requests" ADD COLUMN "split_id" uuid;--> statement-breakpoint
ALTER TABLE "wallet"."sepa_transfers" ADD CONSTRAINT "sepa_transfers_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "wallet"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sepa_transfers_owner_idx" ON "wallet"."sepa_transfers" USING btree ("owner_id","transfer_id");--> statement-breakpoint
CREATE INDEX "splits_owner_idx" ON "wallet"."splits" USING btree ("owner_id","id");--> statement-breakpoint
CREATE INDEX "requests_split_idx" ON "wallet"."requests" USING btree ("split_id");