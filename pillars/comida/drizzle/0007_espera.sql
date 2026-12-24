CREATE TABLE "comida"."waitlist" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"day" text NOT NULL,
	"minutes" integer NOT NULL,
	"party_size" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "waitlist_party_positive" CHECK ("comida"."waitlist"."party_size" > 0)
);
--> statement-breakpoint
ALTER TABLE "comida"."waitlist" ADD CONSTRAINT "waitlist_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "waitlist_owner_slot_idx" ON "comida"."waitlist" USING btree ("owner_id","restaurant_id","day","minutes");