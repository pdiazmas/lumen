CREATE TABLE "identity"."push_links" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"digest" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "push_links_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
CREATE TABLE "identity"."push_tokens" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"web_keys" jsonb,
	"language" text NOT NULL,
	"noticed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "push_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "identity"."push_links" ADD CONSTRAINT "push_links_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "identity"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."push_tokens" ADD CONSTRAINT "push_tokens_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "identity"."sessions"("id") ON DELETE cascade ON UPDATE no action;