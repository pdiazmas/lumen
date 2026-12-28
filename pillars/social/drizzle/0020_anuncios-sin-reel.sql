-- Los de reels ya borrados constan como quitados: no ocupan sitio y se borran a su tiempo (R6A-01).
UPDATE "social"."ads" SET "removed_at" = now() WHERE "post_id" IS NULL AND "removed_at" IS NULL;
