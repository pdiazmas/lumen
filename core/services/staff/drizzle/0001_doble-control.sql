ALTER TABLE "staff"."invites" ADD COLUMN "id" uuid;--> statement-breakpoint
ALTER TABLE "staff"."invites" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "staff"."members" ADD COLUMN "invited_by" uuid;