CREATE TABLE "messaging"."attachments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"uploader_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"size" bigint NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "attachments_created" ON "messaging"."attachments" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "attachments_uploader" ON "messaging"."attachments" USING btree ("uploader_id");