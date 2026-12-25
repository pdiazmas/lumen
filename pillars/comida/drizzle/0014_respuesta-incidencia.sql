ALTER TABLE "comida"."issues" ADD COLUMN "rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comida"."issues" ADD COLUMN "denied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comida"."issues" ADD COLUMN "answer" text DEFAULT '' NOT NULL;