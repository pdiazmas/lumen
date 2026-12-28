CREATE TABLE "trabajo"."contracts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"application_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"worker_name" text NOT NULL,
	"job_title" text NOT NULL,
	"pay_cents" integer NOT NULL,
	"period" text NOT NULL,
	"agreement" text NOT NULL,
	"hours" integer,
	"starts_on" text NOT NULL,
	"terms" text NOT NULL,
	"company_signed_by" uuid,
	"company_signed_at" timestamp with time zone NOT NULL,
	"worker_signed_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"payment_id" uuid,
	CONSTRAINT "contracts_pay_positive" CHECK ("trabajo"."contracts"."pay_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "trabajo"."ratings" (
	"contract_id" uuid NOT NULL,
	"side" text NOT NULL,
	"stars" integer NOT NULL,
	"comment" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "ratings_contract_id_side_pk" PRIMARY KEY("contract_id","side"),
	CONSTRAINT "ratings_stars_range" CHECK ("trabajo"."ratings"."stars" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD CONSTRAINT "contracts_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "trabajo"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo"."contracts" ADD CONSTRAINT "contracts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "trabajo"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo"."ratings" ADD CONSTRAINT "ratings_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "trabajo"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contracts_application_idx" ON "trabajo"."contracts" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "contracts_worker_idx" ON "trabajo"."contracts" USING btree ("worker_id","id");--> statement-breakpoint
CREATE INDEX "contracts_company_idx" ON "trabajo"."contracts" USING btree ("company_id","id");