CREATE TABLE "social"."post_views" (
	"viewer_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"dwell_ms" integer NOT NULL,
	"views" integer NOT NULL,
	"completed" boolean NOT NULL,
	"last_at" timestamp with time zone NOT NULL,
	CONSTRAINT "post_views_viewer_id_post_id_pk" PRIMARY KEY("viewer_id","post_id")
);
--> statement-breakpoint
ALTER TABLE "social"."post_views" ADD CONSTRAINT "post_views_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "social"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_views_viewer" ON "social"."post_views" USING btree ("viewer_id","last_at");