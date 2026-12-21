-- Las identidades de Signal no sirven con Olm: cada dispositivo se vuelve a dar de alta (con sus sobres).
DELETE FROM "messaging"."devices";--> statement-breakpoint
CREATE TABLE "messaging"."one_time_keys" (
	"account_id" uuid NOT NULL,
	"device_id" integer NOT NULL,
	"key_id" text NOT NULL,
	"public_key" "bytea" NOT NULL,
	"signature" "bytea" NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "one_time_keys_account_id_device_id_key_id_pk" PRIMARY KEY("account_id","device_id","key_id")
);
--> statement-breakpoint
DROP TABLE "messaging"."kyber_pre_keys" CASCADE;--> statement-breakpoint
DROP TABLE "messaging"."pre_keys" CASCADE;--> statement-breakpoint
ALTER TABLE "messaging"."devices" ADD COLUMN "signing_key" "bytea" NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging"."devices" ADD COLUMN "fallback_key_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging"."devices" ADD COLUMN "fallback_key" "bytea" NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging"."devices" ADD COLUMN "fallback_key_signature" "bytea" NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging"."one_time_keys" ADD CONSTRAINT "one_time_keys_account_id_device_id_devices_account_id_device_id_fk" FOREIGN KEY ("account_id","device_id") REFERENCES "messaging"."devices"("account_id","device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging"."devices" DROP COLUMN "registration_id";--> statement-breakpoint
ALTER TABLE "messaging"."devices" DROP COLUMN "signed_pre_key_id";--> statement-breakpoint
ALTER TABLE "messaging"."devices" DROP COLUMN "signed_pre_key";--> statement-breakpoint
ALTER TABLE "messaging"."devices" DROP COLUMN "signed_pre_key_signature";--> statement-breakpoint
ALTER TABLE "messaging"."devices" DROP COLUMN "last_resort_kyber_id";--> statement-breakpoint
ALTER TABLE "messaging"."devices" DROP COLUMN "last_resort_kyber";--> statement-breakpoint
ALTER TABLE "messaging"."devices" DROP COLUMN "last_resort_kyber_signature";