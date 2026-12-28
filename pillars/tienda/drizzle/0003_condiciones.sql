ALTER TABLE "tienda"."orders" ADD COLUMN "return_address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "decision_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "returned_by" text;--> statement-breakpoint
ALTER TABLE "tienda"."products" ADD COLUMN "save_key" uuid;--> statement-breakpoint
ALTER TABLE "tienda"."reviews" ADD COLUMN "author_out" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."products" DROP COLUMN "reviewed_since";--> statement-breakpoint
-- Las devoluciones en marcha siguen con la dirección que ya se enseñaba.
UPDATE "tienda"."orders" o SET "return_address" = s."return_address" FROM "tienda"."shops" s WHERE s."id" = o."shop_id" AND o."return_asked_at" IS NOT NULL;
