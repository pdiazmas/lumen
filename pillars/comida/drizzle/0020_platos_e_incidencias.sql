ALTER TABLE "comida"."issues" ADD COLUMN "venue_answer" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."order_items" ADD COLUMN "allergens" text[];--> statement-breakpoint
ALTER TABLE "comida"."order_items" ADD COLUMN "traces" text[];