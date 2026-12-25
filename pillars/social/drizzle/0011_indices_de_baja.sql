CREATE INDEX "media_story" ON "social"."media" USING btree ("story_id") WHERE "social"."media"."story_id" is not null;--> statement-breakpoint
CREATE INDEX "mentions_comment" ON "social"."mentions" USING btree ("comment_id") WHERE "social"."mentions"."comment_id" is not null;--> statement-breakpoint
CREATE INDEX "mentions_story" ON "social"."mentions" USING btree ("story_id") WHERE "social"."mentions"."story_id" is not null;--> statement-breakpoint
CREATE INDEX "post_views_post" ON "social"."post_views" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "reposts_post" ON "social"."reposts" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "saves_post" ON "social"."saves" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "saves_collection" ON "social"."saves" USING btree ("collection_id") WHERE "social"."saves"."collection_id" is not null;