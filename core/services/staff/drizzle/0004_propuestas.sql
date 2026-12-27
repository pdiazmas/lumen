CREATE TABLE "staff"."proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"target_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"decision" jsonb,
	"member_id" uuid NOT NULL,
	"status" text DEFAULT 'pendiente' NOT NULL,
	"answered_by" uuid,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff"."members" ADD COLUMN "own_account" text;--> statement-breakpoint
ALTER TABLE "staff"."proposals" ADD CONSTRAINT "proposals_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff"."proposals" ADD CONSTRAINT "proposals_answered_by_members_id_fk" FOREIGN KEY ("answered_by") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_once" ON "staff"."proposals" USING btree ("kind","target_id") WHERE "staff"."proposals"."status" = 'pendiente';--> statement-breakpoint
CREATE INDEX "proposals_account" ON "staff"."proposals" USING btree ("account_id");