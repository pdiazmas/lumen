CREATE TABLE "citas"."hidden" (
	"owner_id" uuid NOT NULL,
	"hidden_id" uuid NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "hidden_owner_id_hidden_id_source_pk" PRIMARY KEY("owner_id","hidden_id","source")
);
--> statement-breakpoint
CREATE TABLE "citas"."plans" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"plan" text NOT NULL,
	"since" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "citas"."preferences" ADD COLUMN "intentions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "incognito" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "hidden_hidden" ON "citas"."hidden" USING btree ("hidden_id");