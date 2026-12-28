ALTER TABLE "wallet"."transfers" ADD COLUMN "refund_of" uuid;--> statement-breakpoint
CREATE INDEX "transfers_refund_idx" ON "wallet"."transfers" USING btree ("refund_of");