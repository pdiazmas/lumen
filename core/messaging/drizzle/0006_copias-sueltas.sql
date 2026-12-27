CREATE TABLE "messaging"."loose_backups" (
	"object_key" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "loose_backups_created" ON "messaging"."loose_backups" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "envelopes_waiting" ON "messaging"."envelopes" USING btree ("recipient_id","recipient_device_id","sender_id","id");