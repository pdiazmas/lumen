CREATE SCHEMA "wallet";
--> statement-breakpoint
CREATE TABLE "wallet"."accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid,
	"system" text,
	"iban" text,
	"provider_ref" text NOT NULL,
	"address" text,
	"employment" text,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "accounts_owner_id_unique" UNIQUE("owner_id"),
	CONSTRAINT "accounts_system_unique" UNIQUE("system"),
	CONSTRAINT "accounts_iban_unique" UNIQUE("iban")
);
--> statement-breakpoint
CREATE TABLE "wallet"."entries" (
	"transfer_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "entries_transfer_id_account_id_pk" PRIMARY KEY("transfer_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "wallet"."requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"requester_id" uuid NOT NULL,
	"payer_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"concept" text NOT NULL,
	"status" text NOT NULL,
	"transfer_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "requests_amount_positive" CHECK ("wallet"."requests"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "wallet"."transfers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"initiator_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"debit_account_id" uuid NOT NULL,
	"credit_account_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"concept" text NOT NULL,
	"source" text,
	"provider_ref" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "transfers_amount_positive" CHECK ("wallet"."transfers"."amount_cents" > 0),
	CONSTRAINT "transfers_two_accounts" CHECK ("wallet"."transfers"."debit_account_id" <> "wallet"."transfers"."credit_account_id")
);
--> statement-breakpoint
ALTER TABLE "wallet"."entries" ADD CONSTRAINT "entries_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "wallet"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet"."entries" ADD CONSTRAINT "entries_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "wallet"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet"."requests" ADD CONSTRAINT "requests_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "wallet"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet"."transfers" ADD CONSTRAINT "transfers_debit_account_id_accounts_id_fk" FOREIGN KEY ("debit_account_id") REFERENCES "wallet"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet"."transfers" ADD CONSTRAINT "transfers_credit_account_id_accounts_id_fk" FOREIGN KEY ("credit_account_id") REFERENCES "wallet"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entries_account_idx" ON "wallet"."entries" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "requests_payer_idx" ON "wallet"."requests" USING btree ("payer_id","status");--> statement-breakpoint
CREATE INDEX "requests_requester_idx" ON "wallet"."requests" USING btree ("requester_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "transfers_idempotency_idx" ON "wallet"."transfers" USING btree ("initiator_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "transfers_debit_idx" ON "wallet"."transfers" USING btree ("debit_account_id","id");--> statement-breakpoint
CREATE INDEX "transfers_credit_idx" ON "wallet"."transfers" USING btree ("credit_account_id","id");