ALTER TABLE "wallet"."pots" ADD COLUMN "operation_key" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "pots_operation_idx" ON "wallet"."pots" USING btree ("owner_id","operation_key");