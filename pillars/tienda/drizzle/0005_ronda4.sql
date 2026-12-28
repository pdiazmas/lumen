ALTER TABLE "tienda"."orders" ADD COLUMN "promised_by" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
UPDATE "tienda"."orders" SET "decided_at" = "upheld_at" WHERE "upheld_at" IS NOT NULL AND "decided_at" IS NULL;--> statement-breakpoint
ALTER TABLE "tienda"."orders" ADD CONSTRAINT "orders_decided" CHECK ("tienda"."orders"."upheld_at" is null or "tienda"."orders"."decided_at" is not null);