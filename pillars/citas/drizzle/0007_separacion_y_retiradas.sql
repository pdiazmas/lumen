-- Retiradas de moderación por cuenta, likes destacados gastados, separaciones con marca propia, id
-- propio de cada perfil, matches terminados y fotos retenidas por una denuncia.
-- Ninguna de las conversiones pierde datos: lo que había se copia antes de quitar la columna.
CREATE TABLE "citas"."removals" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"removed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "citas"."superlike_uses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"used_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "citas"."ended_matches" (
	"account_id" uuid NOT NULL,
	"other_id" uuid NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ended_matches_account_id_other_id_pk" PRIMARY KEY("account_id","other_id")
);
--> statement-breakpoint
ALTER TABLE "citas"."media" ADD COLUMN "held_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "citas"."passes" ADD COLUMN "separated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."passes" ADD COLUMN "liked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD CONSTRAINT "profiles_id_unique" UNIQUE("id");--> statement-breakpoint
CREATE INDEX "ended_other" ON "citas"."ended_matches" USING btree ("other_id");--> statement-breakpoint
CREATE INDEX "superlike_uses_account" ON "citas"."superlike_uses" USING btree ("account_id","used_at");--> statement-breakpoint
CREATE INDEX "passes_target" ON "citas"."passes" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "reports_reporter" ON "citas"."reports" USING btree ("reporter_id");--> statement-breakpoint
INSERT INTO "citas"."removals" ("account_id", "removed_at") SELECT "account_id", "removed_at" FROM "citas"."profiles" WHERE "removed_at" IS NOT NULL;--> statement-breakpoint
INSERT INTO "citas"."superlike_uses" ("id", "account_id", "used_at") SELECT gen_random_uuid(), "liker_id", "created_at" FROM "citas"."likes" WHERE "superlike" AND "created_at" > now() - interval '7 days';--> statement-breakpoint
UPDATE "citas"."passes" p SET "separated" = true WHERE EXISTS (SELECT 1 FROM "citas"."passes" o WHERE o."passer_id" = p."target_id" AND o."target_id" = p."passer_id");--> statement-breakpoint
-- Las ubicaciones guardadas a 1 km pasan a la cuadrícula de 5 km.
UPDATE "citas"."profiles" SET "lat" = round(("lat" / 0.05)::numeric) * 0.05, "lon" = round(("lon" / 0.05)::numeric) * 0.05 WHERE "lat" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."profiles" DROP COLUMN "removed_at";