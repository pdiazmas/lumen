CREATE TABLE "citas"."likes" (
	"liker_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"item" jsonb,
	"comment" text,
	"superlike" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "likes_liker_id_target_id_pk" PRIMARY KEY("liker_id","target_id")
);
--> statement-breakpoint
CREATE TABLE "citas"."passes" (
	"passer_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "passes_passer_id_target_id_pk" PRIMARY KEY("passer_id","target_id")
);
--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "lat" double precision;--> statement-breakpoint
ALTER TABLE "citas"."profiles" ADD COLUMN "lon" double precision;--> statement-breakpoint
CREATE INDEX "likes_target" ON "citas"."likes" USING btree ("target_id","created_at");