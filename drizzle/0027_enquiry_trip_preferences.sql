CREATE TYPE "public"."enquiry_duration_preference" AS ENUM('3_4_days', '5_6_days', '7_8_days', '8_10_days');--> statement-breakpoint
CREATE TYPE "public"."enquiry_itinerary_style" AS ENUM('relaxed', 'easy', 'balanced', 'packed');--> statement-breakpoint
CREATE TYPE "public"."enquiry_travel_mode" AS ENUM('flights', 'train');--> statement-breakpoint
ALTER TABLE "enquiries" DROP CONSTRAINT "enquiries_traveller_split_check";--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "infants" integer;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "seniors" integer;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "duration_preference" "enquiry_duration_preference";--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "travel_mode" "enquiry_travel_mode";--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "itinerary_style" "enquiry_itinerary_style";--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_infants_check" CHECK ("enquiries"."infants" IS NULL OR "enquiries"."infants" >= 0);--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_seniors_check" CHECK ("enquiries"."seniors" IS NULL OR "enquiries"."seniors" >= 0);--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_traveller_split_check" CHECK ("enquiries"."adults" IS NULL OR "enquiries"."children" IS NULL OR "enquiries"."adults" + "enquiries"."children" + COALESCE("enquiries"."infants", 0) + COALESCE("enquiries"."seniors", 0) = "enquiries"."travellers");