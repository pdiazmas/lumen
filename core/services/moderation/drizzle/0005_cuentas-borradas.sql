-- Las cuentas borradas antes de D-184 dejaron su identificador en la denuncia y su dirección en los
-- avisos (ACT-05). Un aviso de un enlace que nunca tuvo cuenta detrás no se toca.
UPDATE "moderation"."notices" SET "url" = '', "explanation" = '' WHERE "case_id" IN (
	SELECT "id" FROM "moderation"."cases"
	WHERE "account_id" IS NULL AND "status" = 'resuelto' AND "target" IN ('cuenta', 'perfil', 'mensajes')
);--> statement-breakpoint
UPDATE "moderation"."cases" SET "target_id" = gen_random_uuid()
WHERE "account_id" IS NULL AND "status" = 'resuelto' AND "target" IN ('cuenta', 'perfil', 'mensajes');
