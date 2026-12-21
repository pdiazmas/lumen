CREATE SCHEMA "moderation";
--> statement-breakpoint
CREATE TABLE "moderation"."appeals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"decision_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" text DEFAULT 'abierta' NOT NULL,
	"resolution" text,
	"resolved_by" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "moderation"."cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"origin" text NOT NULL,
	"target" text NOT NULL,
	"target_id" uuid NOT NULL,
	"account_id" uuid,
	"reason" text NOT NULL,
	"detection" text NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'abierto' NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "moderation"."decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"action" text NOT NULL,
	"ground" text NOT NULL,
	"statement" text NOT NULL,
	"automated_detection" boolean NOT NULL,
	"staff_id" uuid NOT NULL,
	"decided_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moderation"."notices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"url" text NOT NULL,
	"explanation" text NOT NULL,
	"name" text,
	"email" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moderation"."reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"reporter_id" uuid,
	"reason" text NOT NULL,
	"source_id" uuid,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "moderation"."appeals" ADD CONSTRAINT "appeals_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "moderation"."decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation"."decisions" ADD CONSTRAINT "decisions_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "moderation"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation"."notices" ADD CONSTRAINT "notices_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "moderation"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation"."reports" ADD CONSTRAINT "reports_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "moderation"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "appeals_once" ON "moderation"."appeals" USING btree ("decision_id","account_id");--> statement-breakpoint
CREATE INDEX "appeals_queue" ON "moderation"."appeals" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cases_open_once" ON "moderation"."cases" USING btree ("origin","target","target_id") WHERE "moderation"."cases"."status" = 'abierto';--> statement-breakpoint
CREATE INDEX "cases_queue" ON "moderation"."cases" USING btree ("status","priority","opened_at");--> statement-breakpoint
CREATE INDEX "cases_account" ON "moderation"."cases" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "decisions_case" ON "moderation"."decisions" USING btree ("case_id","decided_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_once" ON "moderation"."reports" USING btree ("case_id","reporter_id");--> statement-breakpoint
CREATE INDEX "reports_reporter" ON "moderation"."reports" USING btree ("reporter_id");