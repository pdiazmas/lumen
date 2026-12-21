CREATE SCHEMA "analytics";
--> statement-breakpoint
CREATE TABLE "analytics"."daily_counts" (
	"day" date NOT NULL,
	"name" text NOT NULL,
	"area" text NOT NULL,
	"to" text DEFAULT '' NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "daily_counts_day_name_area_to_pk" PRIMARY KEY("day","name","area","to")
);
