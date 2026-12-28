ALTER TABLE "comida"."reviews" ADD COLUMN "reply_removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comida"."reviews" ADD COLUMN "author_out" boolean DEFAULT false NOT NULL;