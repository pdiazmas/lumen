CREATE TABLE "wallet"."cards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"last4" text NOT NULL,
	"expiry" text NOT NULL,
	"provider_ref" text NOT NULL,
	"name_on_card" text,
	"shipping_address" text,
	"online" boolean NOT NULL,
	"contactless" boolean NOT NULL,
	"abroad" boolean NOT NULL,
	"atm" boolean NOT NULL,
	"monthly_limit_cents" integer NOT NULL,
	"blocked_categories" text[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cards_limit_not_negative" CHECK ("wallet"."cards"."monthly_limit_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wallet"."pots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"goal_cents" integer,
	"created_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "wallet"."transfers" ADD COLUMN "card_id" uuid;--> statement-breakpoint
ALTER TABLE "wallet"."cards" ADD CONSTRAINT "cards_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "wallet"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet"."pots" ADD CONSTRAINT "pots_id_accounts_id_fk" FOREIGN KEY ("id") REFERENCES "wallet"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cards_owner_idx" ON "wallet"."cards" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "pots_owner_idx" ON "wallet"."pots" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "transfers_card_idx" ON "wallet"."transfers" USING btree ("card_id","created_at");