CREATE SCHEMA "citas";
--> statement-breakpoint
CREATE TABLE "citas"."media" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"object_key" text NOT NULL,
	"bytes" integer NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "citas"."preferences" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"interested_in" jsonb NOT NULL,
	"age_min" integer NOT NULL,
	"age_max" integer NOT NULL,
	"max_distance_km" integer NOT NULL,
	"expand_range" boolean NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "citas"."profiles" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"birth_date" date NOT NULL,
	"gender" text NOT NULL,
	"intention" text NOT NULL,
	"job" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"photo_ids" jsonb NOT NULL,
	"answers" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "media_owner" ON "citas"."media" USING btree ("owner_id");