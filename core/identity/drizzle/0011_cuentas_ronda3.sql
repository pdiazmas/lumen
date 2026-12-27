CREATE TABLE "identity"."closed_contacts" (
	"digest" text PRIMARY KEY NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."previous_usernames" (
	"username" text PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"changed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD COLUMN "confirmed_contact" text;--> statement-breakpoint
ALTER TABLE "identity"."previous_usernames" ADD CONSTRAINT "previous_usernames_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "identity"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "previous_usernames_account_idx" ON "identity"."previous_usernames" USING btree ("account_id");