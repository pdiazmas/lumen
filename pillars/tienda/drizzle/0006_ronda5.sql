ALTER TABLE "tienda"."orders" ADD COLUMN "returnable" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "tienda"."orders" SET "returnable" = true WHERE "return_address" <> '' OR "payout_id" IS NOT NULL;
