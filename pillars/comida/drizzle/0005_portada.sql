CREATE TABLE "comida"."recommendations" (
	"owner_id" uuid NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "recommendations_owner_id_restaurant_id_pk" PRIMARY KEY("owner_id","restaurant_id")
);
--> statement-breakpoint
ALTER TABLE "comida"."reservations" ADD COLUMN "discount_percent" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."restaurants" ADD COLUMN "booking_discount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "comida"."recommendations" ADD CONSTRAINT "recommendations_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "comida"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recommendations_restaurant_idx" ON "comida"."recommendations" USING btree ("restaurant_id");