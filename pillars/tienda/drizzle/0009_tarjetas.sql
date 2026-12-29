CREATE TABLE "tienda"."card_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"buyer_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"session_ref" text,
	"charge_ref" text,
	"opened_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tienda"."seller_accounts" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"account_ref" text NOT NULL,
	"ready" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "card_payments_key" ON "tienda"."card_payments" USING btree ("buyer_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "card_payments_open" ON "tienda"."card_payments" USING btree ("opened_at") WHERE "tienda"."card_payments"."charge_ref" is null;