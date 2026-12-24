CREATE SCHEMA "staff";
--> statement-breakpoint
CREATE TABLE "staff"."audit" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"member_id" uuid,
	"action" text NOT NULL,
	"subject" text,
	"case_ref" text,
	"approved_by" text,
	"mac" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff"."challenges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"invite" text,
	"challenge" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff"."grants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"case_ref" text NOT NULL,
	"justification" text NOT NULL,
	"status" text NOT NULL,
	"approved_by" uuid,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff"."invites" (
	"digest" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"created_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "staff"."members" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff"."security_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"public_key" "bytea" NOT NULL,
	"counter" integer NOT NULL,
	"transports" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "staff"."sessions" (
	"digest" text PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "staff"."audit" ADD CONSTRAINT "audit_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff"."grants" ADD CONSTRAINT "grants_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff"."grants" ADD CONSTRAINT "grants_approved_by_members_id_fk" FOREIGN KEY ("approved_by") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff"."security_keys" ADD CONSTRAINT "security_keys_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff"."sessions" ADD CONSTRAINT "sessions_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "staff"."members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_subject" ON "staff"."audit" USING btree ("subject");--> statement-breakpoint
CREATE INDEX "audit_at" ON "staff"."audit" USING btree ("at");--> statement-breakpoint
CREATE INDEX "grants_member" ON "staff"."grants" USING btree ("member_id","account_id");--> statement-breakpoint
CREATE INDEX "grants_status" ON "staff"."grants" USING btree ("status");--> statement-breakpoint
-- El registro de accesos no se puede cambiar ni borrar (SEC-21): solo añadir líneas.
CREATE FUNCTION "staff"."audit_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'El registro de accesos es inmutable';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "staff"."audit"
  FOR EACH STATEMENT EXECUTE FUNCTION "staff"."audit_append_only"();
