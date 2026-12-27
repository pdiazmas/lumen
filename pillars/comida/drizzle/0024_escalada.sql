ALTER TABLE "comida"."issues" ADD COLUMN "escalated_at" timestamp with time zone;--> statement-breakpoint
UPDATE "comida"."issues" SET "escalated_at" = coalesce("rejected_at", "created_at") WHERE "rejected_at" IS NOT NULL OR "status" = 'soporte' OR "denied_at" IS NOT NULL;
