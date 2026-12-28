CREATE TABLE "comida"."settlements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"payee_id" uuid NOT NULL,
	"orders" integer NOT NULL,
	"gross_cents" integer NOT NULL,
	"commission_cents" integer NOT NULL,
	"net_cents" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"payout_id" uuid
);
--> statement-breakpoint
ALTER TABLE "comida"."orders" ADD COLUMN "settlement_id" uuid;--> statement-breakpoint
ALTER TABLE "comida"."settlements" ADD CONSTRAINT "settlements_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "settlements_restaurant_idx" ON "comida"."settlements" USING btree ("restaurant_id","id");