ALTER TABLE "social"."media" ADD COLUMN "thumb_key" text;--> statement-breakpoint
ALTER TABLE "social"."profiles" ADD COLUMN "taste_reset_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."reports" ADD COLUMN "dismissed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "posts_location" ON "social"."posts" USING btree ("location","created_at") WHERE "social"."posts"."location" is not null;--> statement-breakpoint
CREATE INDEX "profiles_photo" ON "social"."profiles" USING btree ("photo_media_id") WHERE "social"."profiles"."photo_media_id" is not null;