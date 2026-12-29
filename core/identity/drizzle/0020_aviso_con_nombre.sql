ALTER TABLE "identity"."push_tokens" ADD COLUMN "preview_key" text;--> statement-breakpoint
-- Ninguna pantalla lo ofrecía y no hacía nada: lo guardado no lo eligió nadie (D-299).
UPDATE "identity"."notification_prefs" SET "prefs" = "prefs" || '{"lockScreenContent": true}'::jsonb;
