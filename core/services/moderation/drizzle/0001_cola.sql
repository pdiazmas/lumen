DROP INDEX "moderation"."cases_queue";--> statement-breakpoint
CREATE INDEX "cases_opened" ON "moderation"."cases" USING btree ("opened_at");--> statement-breakpoint
CREATE INDEX "notices_case" ON "moderation"."notices" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "cases_queue" ON "moderation"."cases" USING btree ("priority" DESC NULLS LAST,"opened_at") WHERE "moderation"."cases"."status" = 'abierto';