CREATE TYPE "public"."enquiry_note_author_role" AS ENUM('operations', 'vendor');--> statement-breakpoint
CREATE TYPE "public"."vendor_availability" AS ENUM('available', 'unavailable');--> statement-breakpoint
CREATE TYPE "public"."vendor_notification_category" AS ENUM('lead', 'booking', 'payment', 'vendor', 'system');--> statement-breakpoint
CREATE TABLE "enquiry_notes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enquiry_id" uuid NOT NULL,
	"author_user_id" uuid,
	"author_role" "enquiry_note_author_role" NOT NULL,
	"author_name" text NOT NULL,
	"vendor_id" uuid,
	"body" text NOT NULL,
	"visible_to_vendor" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_notes_body_length_check" CHECK (char_length("enquiry_notes"."body") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE TABLE "vendor_notifications" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"category" "vendor_notification_category" NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"entity_type" text,
	"entity_id" uuid,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "adults" integer;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "children" integer;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "return_date" text;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "origin_city" text;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "budget_paise" integer;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "vendor_assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "trip_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "vendor_coordinator_name" text;--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "vendor_coordinator_phone" text;--> statement-breakpoint
ALTER TABLE "system_settings" ADD COLUMN "vendor_response_hours" integer DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "gst_number" text;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "max_active_bookings" integer;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "availability" "vendor_availability" DEFAULT 'available' NOT NULL;--> statement-breakpoint
ALTER TABLE "enquiry_notes" ADD CONSTRAINT "enquiry_notes_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_notes" ADD CONSTRAINT "enquiry_notes_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_notifications" ADD CONSTRAINT "vendor_notifications_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "enquiry_notes_enquiry_id_created_at_idx" ON "enquiry_notes" USING btree ("enquiry_id","created_at");--> statement-breakpoint
CREATE INDEX "vendor_notifications_vendor_id_created_at_idx" ON "vendor_notifications" USING btree ("vendor_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "enquiries_assigned_vendor_id_idx" ON "enquiries" USING btree ("assigned_vendor_id");--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_traveller_split_check" CHECK ("enquiries"."adults" IS NULL OR "enquiries"."children" IS NULL OR "enquiries"."adults" + "enquiries"."children" = "enquiries"."travellers");--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_adults_check" CHECK ("enquiries"."adults" IS NULL OR "enquiries"."adults" >= 0);--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_children_check" CHECK ("enquiries"."children" IS NULL OR "enquiries"."children" >= 0);--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_budget_paise_check" CHECK ("enquiries"."budget_paise" IS NULL OR "enquiries"."budget_paise" >= 0);--> statement-breakpoint
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_vendor_response_hours_check" CHECK ("system_settings"."vendor_response_hours" > 0);--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_max_active_bookings_check" CHECK ("vendors"."max_active_bookings" IS NULL OR "vendors"."max_active_bookings" > 0);--> statement-breakpoint
UPDATE "enquiries" SET "vendor_assigned_at" = "updated_at" WHERE "assigned_vendor_id" IS NOT NULL AND "vendor_lead_status" <> 'unassigned' AND "vendor_assigned_at" IS NULL;
