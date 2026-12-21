CREATE SCHEMA "messaging";
--> statement-breakpoint
CREATE TABLE "messaging"."backups" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"object_key" text NOT NULL,
	"size" bigint NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messaging"."devices" (
	"account_id" uuid NOT NULL,
	"device_id" integer NOT NULL,
	"session_id" uuid NOT NULL,
	"registration_id" integer NOT NULL,
	"identity_key" "bytea" NOT NULL,
	"signed_pre_key_id" integer NOT NULL,
	"signed_pre_key" "bytea" NOT NULL,
	"signed_pre_key_signature" "bytea" NOT NULL,
	"last_resort_kyber_id" integer NOT NULL,
	"last_resort_kyber" "bytea" NOT NULL,
	"last_resort_kyber_signature" "bytea" NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "devices_account_id_device_id_pk" PRIMARY KEY("account_id","device_id"),
	CONSTRAINT "devices_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "messaging"."envelopes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"recipient_id" uuid NOT NULL,
	"recipient_device_id" integer NOT NULL,
	"sender_id" uuid NOT NULL,
	"sender_device_id" integer NOT NULL,
	"type" text NOT NULL,
	"body" "bytea" NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messaging"."kyber_pre_keys" (
	"account_id" uuid NOT NULL,
	"device_id" integer NOT NULL,
	"key_id" integer NOT NULL,
	"public_key" "bytea" NOT NULL,
	"signature" "bytea" NOT NULL,
	CONSTRAINT "kyber_pre_keys_account_id_device_id_key_id_pk" PRIMARY KEY("account_id","device_id","key_id")
);
--> statement-breakpoint
CREATE TABLE "messaging"."pre_keys" (
	"account_id" uuid NOT NULL,
	"device_id" integer NOT NULL,
	"key_id" integer NOT NULL,
	"public_key" "bytea" NOT NULL,
	CONSTRAINT "pre_keys_account_id_device_id_key_id_pk" PRIMARY KEY("account_id","device_id","key_id")
);
--> statement-breakpoint
ALTER TABLE "messaging"."envelopes" ADD CONSTRAINT "envelopes_recipient_id_recipient_device_id_devices_account_id_device_id_fk" FOREIGN KEY ("recipient_id","recipient_device_id") REFERENCES "messaging"."devices"("account_id","device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging"."kyber_pre_keys" ADD CONSTRAINT "kyber_pre_keys_account_id_device_id_devices_account_id_device_id_fk" FOREIGN KEY ("account_id","device_id") REFERENCES "messaging"."devices"("account_id","device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging"."pre_keys" ADD CONSTRAINT "pre_keys_account_id_device_id_devices_account_id_device_id_fk" FOREIGN KEY ("account_id","device_id") REFERENCES "messaging"."devices"("account_id","device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "envelopes_inbox" ON "messaging"."envelopes" USING btree ("recipient_id","recipient_device_id","id");