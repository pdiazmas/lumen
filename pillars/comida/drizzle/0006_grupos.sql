CREATE TABLE "comida"."group_orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"address" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "comida"."orders" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "comida"."group_orders" ADD CONSTRAINT "group_orders_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_group_idx" ON "comida"."orders" USING btree ("group_id");