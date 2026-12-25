-- Hasta la 0010, retirar algo también lo archivaba u ocultaba, y devolverlo ya no toca eso: lo que se
-- retiró entonces no volvería nunca. No enseña nada, porque `removed_at` ya lo esconde (RED-02).
UPDATE "social"."posts" SET "archived" = false WHERE "removed_at" IS NOT NULL AND "archived";--> statement-breakpoint
UPDATE "social"."comments" SET "hidden" = false WHERE "removed_at" IS NOT NULL AND "hidden";
