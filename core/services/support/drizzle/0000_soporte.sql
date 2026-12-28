CREATE SCHEMA "support";
--> statement-breakpoint
CREATE TABLE "support"."cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"account_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"subject" text NOT NULL,
	"status" text DEFAULT 'abierto' NOT NULL,
	"waiting_since" timestamp with time zone,
	"opened_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "support"."messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"staff_id" uuid,
	"staff_name" text,
	"text" text NOT NULL,
	"sent_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "support"."messages" ADD CONSTRAINT "messages_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "support"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cases_account" ON "support"."cases" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "cases_queue" ON "support"."cases" USING btree ("status","waiting_since");--> statement-breakpoint
CREATE INDEX "messages_case" ON "support"."messages" USING btree ("case_id","sent_at");