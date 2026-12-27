ALTER TABLE "citas"."plans" ADD COLUMN "left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "seen_on" date DEFAULT now() NOT NULL;