CREATE TABLE "identity"."approvals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"digest" text NOT NULL,
	"kind" text NOT NULL,
	"account_id" uuid,
	"code_digest" text,
	"pending_id" text,
	"session_id" uuid,
	"device_name" text NOT NULL,
	"number" integer,
	"status" text DEFAULT 'waiting' NOT NULL,
	"approved_by" uuid,
	"sealed_chats" text,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "approvals_digest_unique" UNIQUE("digest"),
	CONSTRAINT "approvals_code_digest_unique" UNIQUE("code_digest"),
	CONSTRAINT "approvals_pending_id_unique" UNIQUE("pending_id"),
	CONSTRAINT "approvals_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
ALTER TABLE "identity"."approvals" ADD CONSTRAINT "approvals_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "identity"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."approvals" ADD CONSTRAINT "approvals_pending_id_pending_logins_id_fk" FOREIGN KEY ("pending_id") REFERENCES "identity"."pending_logins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."approvals" ADD CONSTRAINT "approvals_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "identity"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."approvals" ADD CONSTRAINT "approvals_approved_by_sessions_id_fk" FOREIGN KEY ("approved_by") REFERENCES "identity"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approvals_account_idx" ON "identity"."approvals" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "approvals_approved_by_idx" ON "identity"."approvals" USING btree ("approved_by");