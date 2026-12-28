ALTER TABLE "comida"."food_lists" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comida"."restaurants" ADD COLUMN "removed_at" timestamp with time zone;