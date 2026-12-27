CREATE SCHEMA IF NOT EXISTS "server";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "server"."deleted_accounts" (
	"id" uuid PRIMARY KEY NOT NULL
);
