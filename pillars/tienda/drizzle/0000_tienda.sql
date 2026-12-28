CREATE SCHEMA "tienda";
--> statement-breakpoint
CREATE TABLE "tienda"."order_items" (
	"order_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"variant_name" text NOT NULL,
	"photo_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_cents" integer NOT NULL,
	CONSTRAINT "order_items_order_id_variant_id_pk" PRIMARY KEY("order_id","variant_id")
);
--> statement-breakpoint
CREATE TABLE "tienda"."orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purchase_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"seller_id" uuid NOT NULL,
	"shop_name" text NOT NULL,
	"recipient" text NOT NULL,
	"address" text NOT NULL,
	"subtotal_cents" integer NOT NULL,
	"shipping_cents" integer NOT NULL,
	"commission_cents" integer NOT NULL,
	"ad_commission_cents" integer NOT NULL,
	"tracking" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"shipped_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"return_asked_at" timestamp with time zone,
	"return_text" text DEFAULT '' NOT NULL,
	"returned_at" timestamp with time zone,
	"refund_id" uuid,
	"payout_id" uuid
);
--> statement-breakpoint
CREATE TABLE "tienda"."photos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tienda"."products" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shop_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"price_cents" integer NOT NULL,
	"photo_ids" uuid[] NOT NULL,
	"sold" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "products_price" CHECK ("tienda"."products"."price_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "tienda"."purchases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"buyer_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"total_cents" integer NOT NULL,
	"payment_id" uuid,
	"voided_at" timestamp with time zone,
	"settled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tienda"."reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"reporter_id" uuid,
	"reason" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tienda"."reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"stars" integer NOT NULL,
	"text" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "reviews_stars" CHECK ("tienda"."reviews"."stars" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "tienda"."saved" (
	"account_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	CONSTRAINT "saved_account_id_product_id_pk" PRIMARY KEY("account_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "tienda"."shops" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"shipping_cents" integer NOT NULL,
	"dispatch_days" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "shops_owner_id_unique" UNIQUE("owner_id")
);
--> statement-breakpoint
CREATE TABLE "tienda"."variants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"stock" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "variants_stock" CHECK ("tienda"."variants"."stock" >= 0)
);
--> statement-breakpoint
ALTER TABLE "tienda"."order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "tienda"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD CONSTRAINT "orders_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "tienda"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD CONSTRAINT "orders_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "tienda"."shops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tienda"."products" ADD CONSTRAINT "products_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "tienda"."shops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tienda"."reports" ADD CONSTRAINT "reports_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "tienda"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tienda"."reviews" ADD CONSTRAINT "reviews_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "tienda"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tienda"."saved" ADD CONSTRAINT "saved_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "tienda"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tienda"."variants" ADD CONSTRAINT "variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "tienda"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_items_product" ON "tienda"."order_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "orders_buyer" ON "tienda"."orders" USING btree ("buyer_id");--> statement-breakpoint
CREATE INDEX "orders_shop" ON "tienda"."orders" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "orders_open" ON "tienda"."orders" USING btree ("created_at") WHERE "tienda"."orders"."refund_id" is null and "tienda"."orders"."payout_id" is null;--> statement-breakpoint
CREATE INDEX "photos_owner" ON "tienda"."photos" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "products_shop" ON "tienda"."products" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "products_category" ON "tienda"."products" USING btree ("category","sold");--> statement-breakpoint
CREATE INDEX "products_photos" ON "tienda"."products" USING gin ("photo_ids");--> statement-breakpoint
CREATE UNIQUE INDEX "purchases_key" ON "tienda"."purchases" USING btree ("buyer_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_once" ON "tienda"."reports" USING btree ("product_id","reporter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_author" ON "tienda"."reviews" USING btree ("product_id","author_id");--> statement-breakpoint
CREATE INDEX "variants_product" ON "tienda"."variants" USING btree ("product_id");