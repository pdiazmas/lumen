ALTER TABLE "social"."ads" DROP CONSTRAINT "ads_post_id_posts_id_fk";
--> statement-breakpoint
ALTER TABLE "social"."ads" ALTER COLUMN "post_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."ad_views" ADD COLUMN "seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."ad_views" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."ads" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social"."ads" ADD CONSTRAINT "ads_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "social"."posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_views_last" ON "social"."ad_views" USING btree ("last_at");--> statement-breakpoint
CREATE INDEX "ads_product" ON "social"."ads" USING btree ("product_id");