CREATE TABLE "wallet"."card_declines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"card_id" uuid NOT NULL,
	"merchant" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"channel" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wallet"."requests" ADD COLUMN "operation_key" uuid;--> statement-breakpoint
ALTER TABLE "wallet"."scheduled_payments" ADD COLUMN "operation_key" uuid;--> statement-breakpoint
ALTER TABLE "wallet"."splits" ADD COLUMN "operation_key" uuid;--> statement-breakpoint
ALTER TABLE "wallet"."card_declines" ADD CONSTRAINT "card_declines_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "wallet"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_declines_card_idx" ON "wallet"."card_declines" USING btree ("card_id","id");--> statement-breakpoint
CREATE INDEX "card_declines_owner_idx" ON "wallet"."card_declines" USING btree ("owner_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "requests_operation_idx" ON "wallet"."requests" USING btree ("requester_id","operation_key");--> statement-breakpoint
CREATE UNIQUE INDEX "scheduled_operation_idx" ON "wallet"."scheduled_payments" USING btree ("owner_id","operation_key");--> statement-breakpoint
CREATE UNIQUE INDEX "splits_operation_idx" ON "wallet"."splits" USING btree ("owner_id","operation_key");