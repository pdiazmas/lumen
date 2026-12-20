CREATE TABLE "messaging"."calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"host_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "calls_created" ON "messaging"."calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "calls_host" ON "messaging"."calls" USING btree ("host_id");