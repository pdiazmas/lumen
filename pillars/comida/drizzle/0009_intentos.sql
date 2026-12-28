CREATE TABLE "comida"."order_intents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "order_intents_key_idx" ON "comida"."order_intents" USING btree ("owner_id","idempotency_key");