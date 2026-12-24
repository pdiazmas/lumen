CREATE SCHEMA "trabajo";
--> statement-breakpoint
CREATE TABLE "trabajo"."activity" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"actor_id" uuid,
	"actor_name" text NOT NULL,
	"action" text NOT NULL,
	"subject" text NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trabajo"."alerts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"query" jsonb NOT NULL,
	"seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trabajo"."applications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"status" text NOT NULL,
	"cover_letter" text NOT NULL,
	"answers" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trabajo"."companies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sector" text NOT NULL,
	"city" text NOT NULL,
	"description" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"response_hours" integer,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trabajo"."jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"province" text NOT NULL,
	"schedule" text NOT NULL,
	"contract" text NOT NULL,
	"salary_min_cents" integer NOT NULL,
	"salary_max_cents" integer NOT NULL,
	"salary_period" text NOT NULL,
	"agreement" text NOT NULL,
	"skills" text[] NOT NULL,
	"questions" jsonb NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	CONSTRAINT "jobs_salary_positive" CHECK ("trabajo"."jobs"."salary_min_cents" > 0),
	CONSTRAINT "jobs_salary_band" CHECK ("trabajo"."jobs"."salary_max_cents" >= "trabajo"."jobs"."salary_min_cents"),
	CONSTRAINT "jobs_agreement_present" CHECK (length("trabajo"."jobs"."agreement") >= 3)
);
--> statement-breakpoint
CREATE TABLE "trabajo"."members" (
	"company_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "members_company_id_account_id_pk" PRIMARY KEY("company_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "trabajo"."profiles" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trabajo"."reports" (
	"job_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "reports_job_id_reporter_id_pk" PRIMARY KEY("job_id","reporter_id")
);
--> statement-breakpoint
ALTER TABLE "trabajo"."activity" ADD CONSTRAINT "activity_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "trabajo"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo"."applications" ADD CONSTRAINT "applications_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "trabajo"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo"."jobs" ADD CONSTRAINT "jobs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "trabajo"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo"."members" ADD CONSTRAINT "members_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "trabajo"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo"."reports" ADD CONSTRAINT "reports_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "trabajo"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_company_idx" ON "trabajo"."activity" USING btree ("company_id","id");--> statement-breakpoint
CREATE INDEX "alerts_owner_idx" ON "trabajo"."alerts" USING btree ("owner_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "applications_once_idx" ON "trabajo"."applications" USING btree ("job_id","candidate_id");--> statement-breakpoint
CREATE INDEX "applications_candidate_idx" ON "trabajo"."applications" USING btree ("candidate_id","id");--> statement-breakpoint
CREATE INDEX "jobs_company_idx" ON "trabajo"."jobs" USING btree ("company_id","id");--> statement-breakpoint
CREATE INDEX "jobs_published_idx" ON "trabajo"."jobs" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "members_account_idx" ON "trabajo"."members" USING btree ("account_id");