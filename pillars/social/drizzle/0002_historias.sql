CREATE TABLE "social"."highlight_stories" (
	"highlight_id" uuid NOT NULL,
	"story_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "highlight_stories_highlight_id_story_id_pk" PRIMARY KEY("highlight_id","story_id")
);
--> statement-breakpoint
CREATE TABLE "social"."highlights" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social"."poll_votes" (
	"story_id" uuid NOT NULL,
	"voter_id" uuid NOT NULL,
	"option" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "poll_votes_story_id_voter_id_pk" PRIMARY KEY("story_id","voter_id")
);
--> statement-breakpoint
CREATE TABLE "social"."stories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_id" uuid NOT NULL,
	"audience" text NOT NULL,
	"stickers" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social"."story_answers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social"."story_views" (
	"story_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "story_views_story_id_viewer_id_pk" PRIMARY KEY("story_id","viewer_id")
);
--> statement-breakpoint
ALTER TABLE "social"."mentions" ALTER COLUMN "post_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."media" ADD COLUMN "story_id" uuid;--> statement-breakpoint
ALTER TABLE "social"."mentions" ADD COLUMN "story_id" uuid;--> statement-breakpoint
ALTER TABLE "social"."highlight_stories" ADD CONSTRAINT "highlight_stories_highlight_id_highlights_id_fk" FOREIGN KEY ("highlight_id") REFERENCES "social"."highlights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social"."highlight_stories" ADD CONSTRAINT "highlight_stories_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "social"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social"."poll_votes" ADD CONSTRAINT "poll_votes_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "social"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social"."story_answers" ADD CONSTRAINT "story_answers_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "social"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social"."story_views" ADD CONSTRAINT "story_views_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "social"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "highlight_stories_story" ON "social"."highlight_stories" USING btree ("story_id");--> statement-breakpoint
CREATE INDEX "highlights_owner" ON "social"."highlights" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "poll_votes_voter" ON "social"."poll_votes" USING btree ("voter_id");--> statement-breakpoint
CREATE INDEX "stories_author" ON "social"."stories" USING btree ("author_id","expires_at");--> statement-breakpoint
CREATE INDEX "story_answers_story" ON "social"."story_answers" USING btree ("story_id");--> statement-breakpoint
CREATE INDEX "story_answers_author" ON "social"."story_answers" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "story_views_viewer" ON "social"."story_views" USING btree ("viewer_id");--> statement-breakpoint
ALTER TABLE "social"."media" ADD CONSTRAINT "media_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "social"."stories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social"."mentions" ADD CONSTRAINT "mentions_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "social"."stories"("id") ON DELETE cascade ON UPDATE no action;