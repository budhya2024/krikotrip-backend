CREATE TYPE "public"."vendor_category" AS ENUM('tour_operator', 'resort_hotel', 'transport_fleet', 'adventure_guide');--> statement-breakpoint
CREATE TYPE "public"."vendor_member_status" AS ENUM('invited', 'active', 'disabled');--> statement-breakpoint
CREATE TYPE "public"."vendor_payout_status" AS ENUM('pending', 'processing', 'paid', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."vendor_portal_role" AS ENUM('vendor_admin', 'vendor_manager', 'staff');--> statement-breakpoint
CREATE TYPE "public"."vendor_status" AS ENUM('pending_approval', 'active', 'suspended');--> statement-breakpoint
CREATE TABLE "vendor_members" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"user_id" text,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"portal_role" "vendor_portal_role" DEFAULT 'staff' NOT NULL,
	"status" "vendor_member_status" DEFAULT 'invited' NOT NULL,
	"invite_token_hash" text,
	"invite_expires_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_payouts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"enquiry_id" uuid,
	"amount_paise" integer NOT NULL,
	"status" "vendor_payout_status" DEFAULT 'pending' NOT NULL,
	"reference" text,
	"paid_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_territories" (
	"vendor_id" uuid NOT NULL,
	"destination_id" uuid NOT NULL,
	CONSTRAINT "vendor_territories_vendor_id_destination_id_pk" PRIMARY KEY("vendor_id","destination_id")
);
--> statement-breakpoint
CREATE TABLE "vendor_tour_feedback" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"enquiry_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"feedback" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_tour_feedback_rating_check" CHECK ("vendor_tour_feedback"."rating" >= 1 AND "vendor_tour_feedback"."rating" <= 5)
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"code" text NOT NULL,
	"registration_id" text NOT NULL,
	"business_name" text NOT NULL,
	"contact_person" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"category" "vendor_category" NOT NULL,
	"location" text NOT NULL,
	"commission_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"status" "vendor_status" DEFAULT 'pending_approval' NOT NULL,
	"portal_access" boolean DEFAULT false NOT NULL,
	"rating_avg" numeric(3, 2) DEFAULT '0' NOT NULL,
	"notes" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vendor_members" ADD CONSTRAINT "vendor_members_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_payouts" ADD CONSTRAINT "vendor_payouts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_payouts" ADD CONSTRAINT "vendor_payouts_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_territories" ADD CONSTRAINT "vendor_territories_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_territories" ADD CONSTRAINT "vendor_territories_destination_id_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."destinations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_tour_feedback" ADD CONSTRAINT "vendor_tour_feedback_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_tour_feedback" ADD CONSTRAINT "vendor_tour_feedback_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vendor_members_vendor_id_idx" ON "vendor_members" USING btree ("vendor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_members_vendor_email_idx" ON "vendor_members" USING btree ("vendor_id",lower("email"));--> statement-breakpoint
CREATE INDEX "vendor_payouts_vendor_id_idx" ON "vendor_payouts" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "vendor_payouts_enquiry_id_idx" ON "vendor_payouts" USING btree ("enquiry_id");--> statement-breakpoint
CREATE INDEX "vendor_payouts_status_idx" ON "vendor_payouts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "vendor_payouts_created_at_idx" ON "vendor_payouts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "vendor_territories_vendor_id_idx" ON "vendor_territories" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "vendor_territories_destination_id_idx" ON "vendor_territories" USING btree ("destination_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_tour_feedback_enquiry_id_idx" ON "vendor_tour_feedback" USING btree ("enquiry_id");--> statement-breakpoint
CREATE INDEX "vendor_tour_feedback_vendor_id_idx" ON "vendor_tour_feedback" USING btree ("vendor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vendors_code_idx" ON "vendors" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "vendors_registration_id_idx" ON "vendors" USING btree ("registration_id");--> statement-breakpoint
CREATE INDEX "vendors_status_idx" ON "vendors" USING btree ("status");--> statement-breakpoint
CREATE INDEX "vendors_category_idx" ON "vendors" USING btree ("category");--> statement-breakpoint
CREATE INDEX "vendors_created_at_idx" ON "vendors" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "vendors_deleted_at_idx" ON "vendors" USING btree ("deleted_at");