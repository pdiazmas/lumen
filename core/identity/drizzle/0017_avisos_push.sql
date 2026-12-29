CREATE TABLE "identity"."push_tokens" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"language" text NOT NULL,
	"noticed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "push_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "identity"."push_tokens" ADD CONSTRAINT "push_tokens_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "identity"."sessions"("id") ON DELETE cascade ON UPDATE no action;