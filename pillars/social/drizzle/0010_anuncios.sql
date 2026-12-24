CREATE TABLE "social"."ad_views" (
	"viewer_id" uuid NOT NULL,
	"ad_id" uuid NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"opens" integer DEFAULT 0 NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"last_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ad_views_viewer_id_ad_id_pk" PRIMARY KEY("viewer_id","ad_id")
);
--> statement-breakpoint
CREATE TABLE "social"."ads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"post_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social"."ad_views" ADD CONSTRAINT "ad_views_ad_id_ads_id_fk" FOREIGN KEY ("ad_id") REFERENCES "social"."ads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social"."ads" ADD CONSTRAINT "ads_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "social"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_views_ad" ON "social"."ad_views" USING btree ("ad_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ads_post_product" ON "social"."ads" USING btree ("post_id","product_id");--> statement-breakpoint
CREATE INDEX "ads_owner" ON "social"."ads" USING btree ("owner_id","venue_id");--> statement-breakpoint
CREATE INDEX "ads_active" ON "social"."ads" USING btree ("active","created_at");