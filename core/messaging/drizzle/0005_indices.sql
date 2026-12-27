CREATE INDEX "envelopes_created" ON "messaging"."envelopes" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "envelopes_sender" ON "messaging"."envelopes" USING btree ("sender_id");--> statement-breakpoint
CREATE INDEX "reports_reporter" ON "messaging"."reports" USING btree ("reporter_id");