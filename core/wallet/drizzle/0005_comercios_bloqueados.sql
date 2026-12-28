CREATE TABLE "wallet"."merchant_blocks" (
	"owner_id" uuid NOT NULL,
	"key" text NOT NULL,
	"merchant" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "merchant_blocks_owner_id_key_pk" PRIMARY KEY("owner_id","key")
);
