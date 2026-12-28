ALTER TABLE "tienda"."orders" ADD COLUMN "claim_photo_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "tienda"."shops" ADD COLUMN "business" jsonb;--> statement-breakpoint
CREATE INDEX "orders_claim_photos" ON "tienda"."orders" USING gin ("claim_photo_ids");