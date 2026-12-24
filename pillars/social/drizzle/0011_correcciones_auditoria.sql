ALTER TABLE "social"."media" ADD COLUMN "thumb_key" text;--> statement-breakpoint
ALTER TABLE "social"."profiles" ADD COLUMN "taste_reset_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."reports" ADD COLUMN "dismissed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "media_story" ON "social"."media" USING btree ("story_id") WHERE "social"."media"."story_id" is not null;--> statement-breakpoint
CREATE INDEX "mentions_comment" ON "social"."mentions" USING btree ("comment_id") WHERE "social"."mentions"."comment_id" is not null;--> statement-breakpoint
CREATE INDEX "mentions_story" ON "social"."mentions" USING btree ("story_id") WHERE "social"."mentions"."story_id" is not null;--> statement-breakpoint
CREATE INDEX "post_views_post" ON "social"."post_views" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "posts_location" ON "social"."posts" USING btree ("location","created_at") WHERE "social"."posts"."location" is not null;--> statement-breakpoint
CREATE INDEX "profiles_photo" ON "social"."profiles" USING btree ("photo_media_id") WHERE "social"."profiles"."photo_media_id" is not null;--> statement-breakpoint
CREATE INDEX "reposts_post" ON "social"."reposts" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "saves_post" ON "social"."saves" USING btree ("post_id");