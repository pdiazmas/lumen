ALTER TABLE "citas"."removals" ADD COLUMN "until" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "profiles_recent" ON "citas"."profiles" USING btree ("updated_at","account_id");--> statement-breakpoint
-- Lo que se recordaba de una cuenta borrada cambia de forma (la clave de los perfiles es un UUID).
DELETE FROM "citas"."traces" WHERE length("key") <> 36;
