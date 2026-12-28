CREATE TABLE "citas"."traces" (
	"key" text PRIMARY KEY NOT NULL,
	"sealed" text NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "citas"."passes" ADD COLUMN "passed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "shown_lat" double precision;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "shown_lon" double precision;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "shown_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "gender_changed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "traces_until" ON "citas"."traces" USING btree ("until");--> statement-breakpoint
UPDATE "citas"."profiles" SET "shown_lat" = "lat", "shown_lon" = "lon", "shown_at" = now() WHERE "lat" IS NOT NULL;--> statement-breakpoint
UPDATE "citas"."passes" SET "passed_at" = "created_at" WHERE NOT "separated";
