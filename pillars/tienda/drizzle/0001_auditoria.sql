DROP INDEX "tienda"."orders_buyer";--> statement-breakpoint
DROP INDEX "tienda"."orders_shop";--> statement-breakpoint
ALTER TABLE "tienda"."reports" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."order_items" ADD COLUMN "ad_id" uuid;--> statement-breakpoint
ALTER TABLE "tienda"."order_items" ADD COLUMN "ad_commission_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "cancelled_by" text;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "claim_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "return_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "return_tracking" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "disputed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "dispute_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "upheld_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."photos" ADD COLUMN "small_bytes" integer;--> statement-breakpoint
ALTER TABLE "tienda"."products" ADD COLUMN "sold_out" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."products" ADD COLUMN "search" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."products" ADD COLUMN "reviewed_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."reports" ADD COLUMN "review_id" uuid;--> statement-breakpoint
ALTER TABLE "tienda"."reports" ADD COLUMN "shop_id" uuid;--> statement-breakpoint
ALTER TABLE "tienda"."reports" ADD COLUMN "snapshot" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."reports" ADD COLUMN "photo_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."reviews" ADD COLUMN "returned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."reviews" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."shops" ADD COLUMN "return_address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."shops" ADD COLUMN "search" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."shops" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."reports" ADD CONSTRAINT "reports_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "tienda"."shops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_items_photo" ON "tienda"."order_items" USING btree ("photo_id");--> statement-breakpoint
CREATE INDEX "order_items_ad" ON "tienda"."order_items" USING btree ("ad_id") WHERE "tienda"."order_items"."ad_id" is not null;--> statement-breakpoint
CREATE INDEX "orders_seller" ON "tienda"."orders" USING btree ("seller_id");--> statement-breakpoint
CREATE INDEX "orders_purchase" ON "tienda"."orders" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "orders_settled" ON "tienda"."orders" USING btree ("settled_at");--> statement-breakpoint
CREATE INDEX "orders_disputed" ON "tienda"."orders" USING btree ("disputed_at") WHERE "tienda"."orders"."disputed_at" is not null;--> statement-breakpoint
CREATE INDEX "products_popular" ON "tienda"."products" USING btree ("sold_out","sold" DESC NULLS FIRST,"created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "tienda"."products"."active" and "tienda"."products"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "products_new" ON "tienda"."products" USING btree ("created_at","id") WHERE "tienda"."products"."active" and "tienda"."products"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "products_cheap" ON "tienda"."products" USING btree ("price_cents","created_at" DESC NULLS FIRST) WHERE "tienda"."products"."active" and "tienda"."products"."removed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "purchases_payment" ON "tienda"."purchases" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "purchases_unsettled" ON "tienda"."purchases" USING btree ("created_at") WHERE "tienda"."purchases"."payment_id" is null and not "tienda"."purchases"."settled";--> statement-breakpoint
CREATE UNIQUE INDEX "reports_review_once" ON "tienda"."reports" USING btree ("review_id","reporter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_shop_once" ON "tienda"."reports" USING btree ("shop_id","reporter_id");--> statement-breakpoint
CREATE INDEX "reports_photos" ON "tienda"."reports" USING gin ("photo_ids");--> statement-breakpoint
CREATE INDEX "reviews_recent" ON "tienda"."reviews" USING btree ("product_id","updated_at");--> statement-breakpoint
CREATE INDEX "reviews_by" ON "tienda"."reviews" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "orders_buyer" ON "tienda"."orders" USING btree ("buyer_id","created_at","id");--> statement-breakpoint
CREATE INDEX "orders_shop" ON "tienda"."orders" USING btree ("shop_id","created_at","id");--> statement-breakpoint
ALTER TABLE "tienda"."order_items" ADD CONSTRAINT "order_items_amounts" CHECK ("tienda"."order_items"."quantity" > 0 and "tienda"."order_items"."unit_price_cents" > 0);--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD CONSTRAINT "orders_amounts" CHECK ("tienda"."orders"."subtotal_cents" > 0 and "tienda"."orders"."shipping_cents" >= 0 and "tienda"."orders"."commission_cents" >= 0 and "tienda"."orders"."ad_commission_cents" >= 0 and "tienda"."orders"."commission_cents" + "tienda"."orders"."ad_commission_cents" <= "tienda"."orders"."subtotal_cents");--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD CONSTRAINT "orders_paid_once" CHECK ("tienda"."orders"."refund_id" is null or "tienda"."orders"."payout_id" is null);--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD CONSTRAINT "orders_cancelled" CHECK ("tienda"."orders"."cancelled_at" is null or "tienda"."orders"."shipped_at" is null);--> statement-breakpoint
-- Lo que ya había: textos para buscar, agotados, fechas de cierre y quién canceló no se sabe.
UPDATE "tienda"."shops" SET "search" = translate(lower("name"), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc');--> statement-breakpoint
UPDATE "tienda"."products" SET "search" = translate(lower("name" || ' ' || "description"), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), "sold_out" = NOT EXISTS (SELECT 1 FROM "tienda"."variants" v WHERE v."product_id" = "tienda"."products"."id" AND v."stock" > 0);--> statement-breakpoint
UPDATE "tienda"."orders" SET "settled_at" = "created_at" WHERE "refund_id" IS NOT NULL OR "payout_id" IS NOT NULL;
