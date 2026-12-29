CREATE TABLE "analytics"."crashes" (
	"day" date NOT NULL,
	"digest" text NOT NULL,
	"kind" text NOT NULL,
	"screen" text NOT NULL,
	"fatal" boolean NOT NULL,
	"platform" text NOT NULL,
	"contract" integer NOT NULL,
	"frames" jsonb NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "crashes_day_digest_pk" PRIMARY KEY("day","digest")
);
