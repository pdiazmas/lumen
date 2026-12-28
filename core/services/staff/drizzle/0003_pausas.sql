CREATE TABLE "staff"."pauses" (
	"pillar" text PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff"."pauses" ADD CONSTRAINT "pauses_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;