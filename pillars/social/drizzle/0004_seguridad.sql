CREATE TABLE "social"."post_collaborators" (
	"post_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "post_collaborators_post_id_account_id_pk" PRIMARY KEY("post_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "social"."reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"reporter_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"target_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social"."reposts" (
	"account_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"note" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "reposts_account_id_post_id_pk" PRIMARY KEY("account_id","post_id")
);
--> statement-breakpoint
CREATE TABLE "social"."restricted" (
	"owner_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "restricted_owner_id_account_id_pk" PRIMARY KEY("owner_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "social"."safety" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"hidden_words" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"comments" text DEFAULT 'todos' NOT NULL,
	"tags" text DEFAULT 'todos' NOT NULL,
	"reposts" text DEFAULT 'todos' NOT NULL,
	"sensitive" text DEFAULT 'estandar' NOT NULL,
	"hide_like_counts" boolean DEFAULT false NOT NULL,
	"limit_until" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social"."comments" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."posts" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."profiles" ADD COLUMN "ai_account" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "social"."post_collaborators" ADD CONSTRAINT "post_collaborators_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "social"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social"."reposts" ADD CONSTRAINT "reposts_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "social"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_collaborators_account" ON "social"."post_collaborators" USING btree ("account_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_once" ON "social"."reports" USING btree ("reporter_id","kind","target_id");--> statement-breakpoint
CREATE INDEX "reports_target" ON "social"."reports" USING btree ("kind","target_id");--> statement-breakpoint
CREATE INDEX "reports_account" ON "social"."reports" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "reposts_account" ON "social"."reposts" USING btree ("account_id","created_at");