-- El libro contable solo admite altas (AGENTS.md, regla 3 de Banco): la base de datos rechaza
-- cualquier cambio o borrado de asientos y apuntes, venga de donde venga.
CREATE FUNCTION "wallet"."reject_ledger_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'El libro contable no se edita ni se borra: se corrige con un asiento nuevo';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "transfers_immutable" BEFORE UPDATE OR DELETE ON "wallet"."transfers"
  FOR EACH ROW EXECUTE FUNCTION "wallet"."reject_ledger_change"();
--> statement-breakpoint
CREATE TRIGGER "entries_immutable" BEFORE UPDATE OR DELETE ON "wallet"."entries"
  FOR EACH ROW EXECUTE FUNCTION "wallet"."reject_ledger_change"();
--> statement-breakpoint
CREATE TRIGGER "transfers_no_truncate" BEFORE TRUNCATE ON "wallet"."transfers"
  FOR EACH STATEMENT EXECUTE FUNCTION "wallet"."reject_ledger_change"();
--> statement-breakpoint
CREATE TRIGGER "entries_no_truncate" BEFORE TRUNCATE ON "wallet"."entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "wallet"."reject_ledger_change"();
--> statement-breakpoint
-- Doble entrada: al cerrar la transacción, los apuntes de cada asiento tienen que sumar cero.
CREATE FUNCTION "wallet"."check_transfer_balanced"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT COALESCE(SUM("amount_cents"), 0) FROM "wallet"."entries"
      WHERE "transfer_id" = NEW."transfer_id") <> 0 THEN
    RAISE EXCEPTION 'Los apuntes del asiento % no suman cero', NEW."transfer_id";
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "entries_balanced" AFTER INSERT ON "wallet"."entries"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "wallet"."check_transfer_balanced"();
