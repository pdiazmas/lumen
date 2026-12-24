ALTER TABLE "identity"."accounts" ADD COLUMN "deleting_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "identity"."otp_challenges" ADD COLUMN "purpose" text DEFAULT 'login' NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."recoveries" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "accounts_username_prefix_idx" ON "identity"."accounts" USING btree ("username" text_pattern_ops);--> statement-breakpoint
CREATE INDEX "contacts_account_idx" ON "identity"."contacts" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "passkeys_account_idx" ON "identity"."passkeys" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "pending_logins_account_idx" ON "identity"."pending_logins" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "session_tokens_expires_idx" ON "identity"."session_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "verifications_account_idx" ON "identity"."verifications" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "webauthn_challenges_account_idx" ON "identity"."webauthn_challenges" USING btree ("account_id");