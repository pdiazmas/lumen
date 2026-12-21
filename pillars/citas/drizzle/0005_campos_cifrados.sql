-- Cifrado a nivel de campo de orientación, intención y preferencias, y de fotos y audios (SEC-15).
-- Detalle y mensajes de las denuncias, también cifrados.
-- Consentimiento explícito para esos datos (RGPD art. 9.2.a).
-- Los datos anteriores eran sintéticos y sin cifrar (beta): se borran para no mezclar formatos.
DELETE FROM "citas"."likes";--> statement-breakpoint
DELETE FROM "citas"."passes";--> statement-breakpoint
DELETE FROM "citas"."hidden";--> statement-breakpoint
DELETE FROM "citas"."plans";--> statement-breakpoint
DELETE FROM "citas"."reports";--> statement-breakpoint
DELETE FROM "citas"."media";--> statement-breakpoint
DELETE FROM "citas"."preferences";--> statement-breakpoint
DELETE FROM "citas"."profiles";--> statement-breakpoint
ALTER TABLE "citas"."preferences" DROP COLUMN "interested_in";--> statement-breakpoint
ALTER TABLE "citas"."preferences" DROP COLUMN "intentions";--> statement-breakpoint
ALTER TABLE "citas"."profiles" DROP COLUMN "gender";--> statement-breakpoint
ALTER TABLE "citas"."profiles" DROP COLUMN "intention";--> statement-breakpoint
ALTER TABLE "citas"."preferences" ADD COLUMN "sensitive" text NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "sensitive" text NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "consented_at" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "consent_version" text NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."reports" DROP COLUMN "details";--> statement-breakpoint
ALTER TABLE "citas"."reports" DROP COLUMN "messages";--> statement-breakpoint
ALTER TABLE "citas"."reports" ADD COLUMN "evidence" text NOT NULL;
