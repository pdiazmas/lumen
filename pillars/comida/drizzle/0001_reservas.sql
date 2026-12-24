CREATE TABLE "comida"."favorites" (
	"owner_id" uuid NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "favorites_owner_id_restaurant_id_pk" PRIMARY KEY("owner_id","restaurant_id")
);
--> statement-breakpoint
CREATE TABLE "comida"."issues" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"text" text NOT NULL,
	"positions" integer[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comida"."reservations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"day" text NOT NULL,
	"minutes" integer NOT NULL,
	"party_size" integer NOT NULL,
	"occasion" text NOT NULL,
	"notes" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "reservations_party_positive" CHECK ("comida"."reservations"."party_size" > 0)
);
--> statement-breakpoint
CREATE TABLE "comida"."reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"stars" integer NOT NULL,
	"text" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "reviews_stars_range" CHECK ("comida"."reviews"."stars" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "comida"."restaurants" ADD COLUMN "seats" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."favorites" ADD CONSTRAINT "favorites_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comida"."issues" ADD CONSTRAINT "issues_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "comida"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comida"."reservations" ADD CONSTRAINT "reservations_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comida"."reviews" ADD CONSTRAINT "reviews_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reservations_restaurant_idx" ON "comida"."reservations" USING btree ("restaurant_id","day");--> statement-breakpoint
CREATE INDEX "reservations_owner_idx" ON "comida"."reservations" USING btree ("owner_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_author_idx" ON "comida"."reviews" USING btree ("restaurant_id","author_id");