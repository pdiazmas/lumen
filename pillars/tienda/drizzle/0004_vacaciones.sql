ALTER TABLE "tienda"."orders" ADD COLUMN "return_address_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."shops" ADD COLUMN "paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_number" ON "tienda"."orders" USING btree (right("id"::text, 8));