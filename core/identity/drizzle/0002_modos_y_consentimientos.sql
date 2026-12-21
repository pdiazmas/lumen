CREATE TABLE "identity"."consents" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "identity"."consents_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"account_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"granted" boolean NOT NULL,
	"version" text NOT NULL,
	"decided_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."modes" (
	"account_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"enabled" boolean NOT NULL,
	"visibility" text NOT NULL,
	"messages" text NOT NULL,
	"location" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "modes_account_id_mode_pk" PRIMARY KEY("account_id","mode")
);
--> statement-breakpoint
ALTER TABLE "identity"."consents" ADD CONSTRAINT "consents_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "identity"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."modes" ADD CONSTRAINT "modes_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "identity"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consents_account_idx" ON "identity"."consents" USING btree ("account_id","id");