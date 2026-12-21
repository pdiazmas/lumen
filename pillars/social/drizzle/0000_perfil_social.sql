CREATE SCHEMA "social";
--> statement-breakpoint
CREATE TABLE "social"."best_friends" (
	"owner_id" uuid NOT NULL,
	"friend_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "best_friends_owner_id_friend_id_pk" PRIMARY KEY("owner_id","friend_id")
);
--> statement-breakpoint
CREATE TABLE "social"."follows" (
	"follower_id" uuid NOT NULL,
	"followee_id" uuid NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "follows_follower_id_followee_id_pk" PRIMARY KEY("follower_id","followee_id")
);
--> statement-breakpoint
CREATE TABLE "social"."profiles" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"link" text,
	"private" boolean DEFAULT false NOT NULL,
	"show_verified" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "best_friends_friend" ON "social"."best_friends" USING btree ("friend_id");--> statement-breakpoint
CREATE INDEX "follows_followee" ON "social"."follows" USING btree ("followee_id","status","created_at");--> statement-breakpoint
CREATE INDEX "follows_follower" ON "social"."follows" USING btree ("follower_id","status","created_at");