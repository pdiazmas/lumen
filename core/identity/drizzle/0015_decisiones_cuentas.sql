CREATE TABLE "identity"."used_perks" (
	"digest" text PRIMARY KEY NOT NULL,
	"trial" boolean NOT NULL,
	"invitation" boolean NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL
);
