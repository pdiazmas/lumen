-- Antes de 0007 no se apuntaba de quién era el nombre: al darse de baja esa persona no se podría quitar.
UPDATE "trabajo"."activity" SET "subject" = '' WHERE "subject_id" IS NULL AND "action" IN ('miembro-invitado', 'miembro-anadido', 'invitacion-rechazada', 'miembro-quitado');
