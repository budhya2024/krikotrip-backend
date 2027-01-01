ALTER TABLE "enquiries" ADD COLUMN "offer_id" uuid;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "offer_title_snapshot" text;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "offer_badge_snapshot" text;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_offer_id_home_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."home_offers"("id") ON DELETE set null ON UPDATE no action;