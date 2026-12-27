DROP INDEX "wallet"."entries_account_idx";--> statement-breakpoint
DROP INDEX "wallet"."scheduled_due_idx";--> statement-breakpoint
ALTER TABLE "wallet"."scheduled_payments" ADD COLUMN "anchor_day" integer;--> statement-breakpoint
UPDATE "wallet"."scheduled_payments" SET "anchor_day" = substr("next_on", 9, 2)::integer;--> statement-breakpoint
ALTER TABLE "wallet"."scheduled_payments" ALTER COLUMN "anchor_day" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet"."scheduled_payments" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
-- Fecha antigua: conserva la marca de «no salió» sin dar hoy un aviso de algo de hace semanas.
UPDATE "wallet"."scheduled_payments" SET "failed_at" = now() - interval '8 days' WHERE "last_failed" AND "ended_at" IS NULL;--> statement-breakpoint
ALTER TABLE "wallet"."transfers" ADD COLUMN "origin" text;--> statement-breakpoint
CREATE INDEX "entries_account_idx" ON "wallet"."entries" USING btree ("account_id","created_at","amount_cents");--> statement-breakpoint
CREATE INDEX "scheduled_due_idx" ON "wallet"."scheduled_payments" USING btree ("next_on") WHERE "wallet"."scheduled_payments"."ended_at" is null;--> statement-breakpoint
ALTER TABLE "wallet"."scheduled_payments" DROP COLUMN "last_failed";--> statement-breakpoint
-- Doble entrada también desde el asiento: al cerrar la transacción tiene que tener justo sus dos
-- apuntes, con su importe y en sus cuentas. Un asiento sin apuntes ya no puede existir.
CREATE FUNCTION "wallet"."check_transfer_entries"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM "wallet"."entries" e WHERE e."transfer_id" = NEW."id") <> 2
    OR NOT EXISTS (SELECT 1 FROM "wallet"."entries" e WHERE e."transfer_id" = NEW."id"
      AND e."account_id" = NEW."debit_account_id" AND e."amount_cents" = -NEW."amount_cents")
    OR NOT EXISTS (SELECT 1 FROM "wallet"."entries" e WHERE e."transfer_id" = NEW."id"
      AND e."account_id" = NEW."credit_account_id" AND e."amount_cents" = NEW."amount_cents")
  THEN
    RAISE EXCEPTION 'Los apuntes del asiento % no son los suyos', NEW."id";
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "transfers_have_entries" AFTER INSERT ON "wallet"."transfers"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "wallet"."check_transfer_entries"();
