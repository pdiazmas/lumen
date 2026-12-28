ALTER TABLE "social"."media" ADD COLUMN "kind" text DEFAULT 'foto' NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."media" ADD COLUMN "bytes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."media" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "social"."media" ADD COLUMN "poster_key" text;--> statement-breakpoint
ALTER TABLE "social"."media" ADD COLUMN "subtitles" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."media" ADD COLUMN "overlay" text;--> statement-breakpoint
ALTER TABLE "social"."posts" ADD COLUMN "reel" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."posts" ADD COLUMN "music" jsonb;--> statement-breakpoint
CREATE INDEX "posts_reels" ON "social"."posts" USING btree ("reel","created_at");