CREATE TABLE "citas"."like_uses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"used_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "like_uses_account" ON "citas"."like_uses" USING btree ("account_id","used_at");