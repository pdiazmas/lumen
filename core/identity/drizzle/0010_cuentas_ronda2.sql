CREATE TABLE "identity"."removed_contacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"digest" text NOT NULL,
	"account_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"sealed_value" text NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "identity"."recoveries" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "identity"."verifications" ADD COLUMN "failed_proofs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."removed_contacts" ADD CONSTRAINT "removed_contacts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "identity"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "removed_contacts_account_idx" ON "identity"."removed_contacts" USING btree ("account_id");