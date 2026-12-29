CREATE TABLE "moderation"."media_checks" (
	"media_id" uuid PRIMARY KEY NOT NULL,
	"origin" text NOT NULL,
	"target" text NOT NULL,
	"target_id" uuid NOT NULL,
	"account_id" uuid,
	"attempts" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "media_checks_waiting" ON "moderation"."media_checks" USING btree ("created_at") WHERE "moderation"."media_checks"."checked_at" is null;--> statement-breakpoint
CREATE INDEX "media_checks_account" ON "moderation"."media_checks" USING btree ("account_id");