CREATE TABLE "wallet"."cashback_claims" (
	"charge_id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"claim_key" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet"."disputes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"transfer_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"details" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "disputes_transfer_id_unique" UNIQUE("transfer_id")
);
--> statement-breakpoint
CREATE TABLE "wallet"."scheduled_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"payee_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"concept" text NOT NULL,
	"every" text NOT NULL,
	"next_on" text NOT NULL,
	"run_key" uuid NOT NULL,
	"last_failed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "scheduled_amount_positive" CHECK ("wallet"."scheduled_payments"."amount_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "wallet"."cashback_claims" ADD CONSTRAINT "cashback_claims_charge_id_transfers_id_fk" FOREIGN KEY ("charge_id") REFERENCES "wallet"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet"."disputes" ADD CONSTRAINT "disputes_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "wallet"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "disputes_owner_idx" ON "wallet"."disputes" USING btree ("owner_id","id");--> statement-breakpoint
CREATE INDEX "scheduled_owner_idx" ON "wallet"."scheduled_payments" USING btree ("owner_id","id");--> statement-breakpoint
CREATE INDEX "scheduled_due_idx" ON "wallet"."scheduled_payments" USING btree ("next_on");