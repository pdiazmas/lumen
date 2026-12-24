CREATE SCHEMA "comida";
--> statement-breakpoint
CREATE TABLE "comida"."addresses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"label" text NOT NULL,
	"line" text NOT NULL,
	"instructions" text NOT NULL,
	"contactless" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comida"."dishes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"section" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"price_cents" integer NOT NULL,
	"allergens" text[] NOT NULL,
	"traces" text[] NOT NULL,
	"diets" text[] NOT NULL,
	"position" integer NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	CONSTRAINT "dishes_price_positive" CHECK ("comida"."dishes"."price_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "comida"."order_items" (
	"order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"dish_id" uuid NOT NULL,
	"name" text NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"quantity" integer NOT NULL,
	"note" text NOT NULL,
	CONSTRAINT "order_items_order_id_position_pk" PRIMARY KEY("order_id","position"),
	CONSTRAINT "order_items_quantity_positive" CHECK ("comida"."order_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "comida"."orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"restaurant_name" text NOT NULL,
	"mode" text NOT NULL,
	"address" text NOT NULL,
	"instructions" text NOT NULL,
	"contactless" boolean NOT NULL,
	"subtotal_cents" integer NOT NULL,
	"delivery_fee_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"prep_minutes" integer NOT NULL,
	"payment_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	"refund_cents" integer DEFAULT 0 NOT NULL,
	"refund_id" uuid,
	CONSTRAINT "orders_total_positive" CHECK ("comida"."orders"."total_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "comida"."restaurants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"cuisine" text NOT NULL,
	"price_level" integer NOT NULL,
	"description" text NOT NULL,
	"address" text NOT NULL,
	"prep_minutes" integer NOT NULL,
	"delivery_fee_cents" integer NOT NULL,
	"delivery" boolean NOT NULL,
	"pickup" boolean NOT NULL,
	"opens_at" integer NOT NULL,
	"closes_at" integer NOT NULL,
	"position" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comida"."dishes" ADD CONSTRAINT "dishes_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comida"."order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "comida"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comida"."orders" ADD CONSTRAINT "orders_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "addresses_owner_idx" ON "comida"."addresses" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "dishes_restaurant_idx" ON "comida"."dishes" USING btree ("restaurant_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_idempotency_idx" ON "comida"."orders" USING btree ("owner_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "orders_owner_idx" ON "comida"."orders" USING btree ("owner_id","id");