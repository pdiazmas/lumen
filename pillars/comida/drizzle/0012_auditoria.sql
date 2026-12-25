ALTER TABLE "comida"."dishes" ADD COLUMN "plain" text GENERATED ALWAYS AS (translate(lower(name || ' ' || section), 'áàäâãéèëêíìïîóòöôõúùüûñç·', 'aaaaaeeeeiiiiooooouuuunc')) STORED NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."issues" ADD COLUMN "denied" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."issues" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comida"."order_intents" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comida"."order_intents" ADD COLUMN "settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comida"."reservations" ADD COLUMN "by_venue" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."restaurants" ADD COLUMN "paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."restaurants" ADD COLUMN "plain" text GENERATED ALWAYS AS (translate(lower(name || ' ' || description), 'áàäâãéèëêíìïîóòöôõúùüûñç·', 'aaaaaeeeeiiiiooooouuuunc')) STORED NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_restaurant_idx" ON "comida"."orders" USING btree ("restaurant_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_unsettled_idx" ON "comida"."orders" USING btree ("restaurant_id","id") WHERE "comida"."orders"."settlement_id" is null;--> statement-breakpoint
CREATE INDEX "orders_refund_pending_idx" ON "comida"."orders" USING btree ("id") WHERE "comida"."orders"."refund_cents" > 0 and "comida"."orders"."refund_id" is null;--> statement-breakpoint
-- Platos ya guardados con una dieta que sus alérgenos desmienten (COM-23): se quita la dieta.
UPDATE "comida"."dishes" SET "diets" = array_remove("diets", 'sin-gluten') WHERE 'gluten' = ANY("allergens" || "traces");--> statement-breakpoint
UPDATE "comida"."dishes" SET "diets" = array_remove("diets", 'vegetariano') WHERE "allergens" && ARRAY['pescado', 'crustaceos', 'moluscos'];--> statement-breakpoint
UPDATE "comida"."dishes" SET "diets" = array_remove("diets", 'vegano') WHERE "allergens" && ARRAY['lacteos', 'huevos', 'pescado', 'crustaceos', 'moluscos'];--> statement-breakpoint
-- Mesas y esperas en locales que ya cerraron: antes, cerrar no las anulaba y nadie avisaba.
UPDATE "comida"."reservations" SET "cancelled_at" = now(), "by_venue" = true FROM "comida"."restaurants" WHERE "restaurants"."id" = "reservations"."restaurant_id" AND NOT "restaurants"."active" AND "reservations"."cancelled_at" IS NULL AND "reservations"."day" >= to_char(now(), 'YYYY-MM-DD');--> statement-breakpoint
DELETE FROM "comida"."waitlist" USING "comida"."restaurants" WHERE "restaurants"."id" = "waitlist"."restaurant_id" AND NOT "restaurants"."active";
