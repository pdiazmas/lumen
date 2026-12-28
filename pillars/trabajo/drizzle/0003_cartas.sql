CREATE TABLE "trabajo"."cover_letters" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "cover_letters_owner_idx" ON "trabajo"."cover_letters" USING btree ("owner_id","id");