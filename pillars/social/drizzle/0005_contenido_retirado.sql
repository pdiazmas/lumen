ALTER TABLE "social"."comments" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."posts" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."stories" ADD COLUMN "removed_at" timestamp with time zone;