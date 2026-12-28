ALTER TABLE "comida"."reservations" ADD COLUMN "no_show" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."restaurants" ADD COLUMN "business" jsonb;