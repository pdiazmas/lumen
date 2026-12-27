DROP INDEX "moderation"."cases_queue";--> statement-breakpoint
ALTER TABLE "moderation"."notices" ADD COLUMN "ref" integer;--> statement-breakpoint
ALTER TABLE "moderation"."notices" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "cases_queue" ON "moderation"."cases" USING btree ("priority" DESC NULLS LAST,("target" = 'enlace'),"opened_at","id") WHERE "moderation"."cases"."status" = 'abierto';--> statement-breakpoint
ALTER TABLE "moderation"."appeals" ADD CONSTRAINT "appeals_status_known" CHECK ("moderation"."appeals"."status" in ('abierta', 'confirmada', 'revocada'));--> statement-breakpoint
ALTER TABLE "moderation"."cases" ADD CONSTRAINT "cases_status_known" CHECK ("moderation"."cases"."status" in ('abierto', 'resuelto'));