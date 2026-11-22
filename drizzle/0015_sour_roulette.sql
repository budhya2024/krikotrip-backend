CREATE SEQUENCE IF NOT EXISTS "enquiry_reference_seq" START WITH 1;--> statement-breakpoint
CREATE TYPE "public"."enquiry_actor_type" AS ENUM('customer', 'super_admin', 'system', 'vendor');--> statement-breakpoint
CREATE TYPE "public"."enquiry_payment_status" AS ENUM('unpaid', 'partially_paid', 'paid', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."enquiry_source" AS ENUM('package_booking', 'callback_request', 'hero_search', 'admin', 'chatbot');--> statement-breakpoint
CREATE TYPE "public"."enquiry_status" AS ENUM('new', 'pending', 'in_progress', 'confirmed', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."enquiry_vendor_lead_status" AS ENUM('unassigned', 'sent_to_vendor', 'accepted', 'declined');--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reference" text NOT NULL,
	"source" "enquiry_source" DEFAULT 'package_booking' NOT NULL,
	"package_id" uuid,
	"package_title_snapshot" text,
	"destination_id" uuid,
	"customer_user_id" uuid,
	"customer_name" text NOT NULL,
	"customer_email" text,
	"phone_country_code" text DEFAULT '+91' NOT NULL,
	"phone" text NOT NULL,
	"travel_date" text,
	"travellers" integer DEFAULT 1 NOT NULL,
	"message" text,
	"page_path" text,
	"status" "enquiry_status" DEFAULT 'new' NOT NULL,
	"unit_price_paise" integer,
	"estimate_paise" integer,
	"coupon_discount_paise" integer DEFAULT 0 NOT NULL,
	"loyalty_points_reserved" integer DEFAULT 0 NOT NULL,
	"loyalty_discount_paise" integer DEFAULT 0 NOT NULL,
	"base_cost_paise" integer,
	"markup_percent" numeric,
	"tax_percent" numeric,
	"discount_paise" integer DEFAULT 0 NOT NULL,
	"final_price_paise" integer,
	"vendor_payout_paise" integer,
	"agency_margin_paise" integer,
	"payment_status" "enquiry_payment_status" DEFAULT 'unpaid' NOT NULL,
	"amount_paid_paise" integer DEFAULT 0 NOT NULL,
	"payment_mode" text,
	"hotel_category" text,
	"meal_plan" text,
	"pickup_point" text,
	"inclusions_snapshot" text[],
	"assigned_vendor_id" uuid,
	"vendor_lead_status" "enquiry_vendor_lead_status" DEFAULT 'unassigned' NOT NULL,
	"vendor_responded_at" timestamp with time zone,
	"vendor_response_note" text,
	"admin_notes" text,
	"cancel_reason" text,
	"confirmed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"ip_hash" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiries_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "enquiry_status_history" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enquiry_id" uuid NOT NULL,
	"from_status" "enquiry_status",
	"to_status" "enquiry_status" NOT NULL,
	"actor_type" "enquiry_actor_type" DEFAULT 'system' NOT NULL,
	"actor_user_id" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_package_id_tour_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."tour_packages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_destination_id_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."destinations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_status_history" ADD CONSTRAINT "enquiry_status_history_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "enquiries_reference_idx" ON "enquiries" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "enquiries_status_idx" ON "enquiries" USING btree ("status");--> statement-breakpoint
CREATE INDEX "enquiries_source_idx" ON "enquiries" USING btree ("source");--> statement-breakpoint
CREATE INDEX "enquiries_customer_user_id_idx" ON "enquiries" USING btree ("customer_user_id");--> statement-breakpoint
CREATE INDEX "enquiries_package_id_idx" ON "enquiries" USING btree ("package_id");--> statement-breakpoint
CREATE INDEX "enquiries_destination_id_idx" ON "enquiries" USING btree ("destination_id");--> statement-breakpoint
CREATE INDEX "enquiries_created_at_idx" ON "enquiries" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "enquiries_deleted_at_idx" ON "enquiries" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "enquiry_status_history_enquiry_id_idx" ON "enquiry_status_history" USING btree ("enquiry_id","created_at");