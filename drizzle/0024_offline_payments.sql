CREATE TYPE "public"."enquiry_payment_entry_status" AS ENUM('confirmed', 'pending', 'rejected', 'void');--> statement-breakpoint
CREATE TYPE "public"."enquiry_payment_kind" AS ENUM('payment', 'refund');--> statement-breakpoint
CREATE TYPE "public"."payment_due_on" AS ENUM('date', 'trip_start', 'trip_end');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other');--> statement-breakpoint
CREATE TYPE "public"."payment_party" AS ENUM('agency', 'vendor');--> statement-breakpoint
CREATE TYPE "public"."payment_recorder_role" AS ENUM('admin', 'vendor_member');--> statement-breakpoint
CREATE TYPE "public"."vendor_cash_handover_status" AS ENUM('confirmed', 'void');--> statement-breakpoint
CREATE TABLE "enquiry_payment_plan_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enquiry_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	"label" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"due_on" "payment_due_on" NOT NULL,
	"due_date" text,
	"collector" "payment_party" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_payment_plan_items_amount_check" CHECK ("enquiry_payment_plan_items"."amount_paise" > 0),
	CONSTRAINT "enquiry_payment_plan_items_due_date_check" CHECK (("enquiry_payment_plan_items"."due_on" = 'date') = ("enquiry_payment_plan_items"."due_date" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "enquiry_payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enquiry_id" uuid NOT NULL,
	"receipt_number" text NOT NULL,
	"kind" "enquiry_payment_kind" NOT NULL,
	"amount_paise" integer NOT NULL,
	"method" "payment_method" NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"party" "payment_party" NOT NULL,
	"vendor_id" uuid,
	"handled_by_name" text NOT NULL,
	"reference" text,
	"note" text,
	"proof_media_id" uuid,
	"status" "enquiry_payment_entry_status" NOT NULL,
	"status_reason" text,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"recorded_by_user_id" uuid,
	"recorded_by_role" "payment_recorder_role" NOT NULL,
	"editable_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_payments_amount_check" CHECK ("enquiry_payments"."amount_paise" > 0),
	CONSTRAINT "enquiry_payments_vendor_party_check" CHECK (("enquiry_payments"."party" = 'vendor') = ("enquiry_payments"."vendor_id" IS NOT NULL)),
	CONSTRAINT "enquiry_payments_status_reason_check" CHECK ("enquiry_payments"."status" NOT IN ('rejected', 'void') OR "enquiry_payments"."status_reason" IS NOT NULL),
	CONSTRAINT "enquiry_payments_note_length_check" CHECK ("enquiry_payments"."note" IS NULL OR char_length("enquiry_payments"."note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "vendor_cash_handovers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"enquiry_id" uuid,
	"amount_paise" integer NOT NULL,
	"method" "payment_method" NOT NULL,
	"handed_over_at" timestamp with time zone NOT NULL,
	"received_by_name" text NOT NULL,
	"reference" text,
	"note" text,
	"status" "vendor_cash_handover_status" DEFAULT 'confirmed' NOT NULL,
	"status_reason" text,
	"recorded_by_user_id" uuid,
	"editable_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_cash_handovers_amount_check" CHECK ("vendor_cash_handovers"."amount_paise" > 0),
	CONSTRAINT "vendor_cash_handovers_status_reason_check" CHECK ("vendor_cash_handovers"."status" <> 'void' OR "vendor_cash_handovers"."status_reason" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "vendor_collection_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "enquiry_payment_plan_items" ADD CONSTRAINT "enquiry_payment_plan_items_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_payments" ADD CONSTRAINT "enquiry_payments_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_payments" ADD CONSTRAINT "enquiry_payments_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_payments" ADD CONSTRAINT "enquiry_payments_proof_media_id_media_assets_id_fk" FOREIGN KEY ("proof_media_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_payments" ADD CONSTRAINT "enquiry_payments_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_payments" ADD CONSTRAINT "enquiry_payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_cash_handovers" ADD CONSTRAINT "vendor_cash_handovers_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_cash_handovers" ADD CONSTRAINT "vendor_cash_handovers_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_cash_handovers" ADD CONSTRAINT "vendor_cash_handovers_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "enquiry_payment_plan_items_enquiry_id_sort_order_idx" ON "enquiry_payment_plan_items" USING btree ("enquiry_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "enquiry_payments_receipt_number_idx" ON "enquiry_payments" USING btree ("receipt_number");--> statement-breakpoint
CREATE INDEX "enquiry_payments_enquiry_id_received_at_idx" ON "enquiry_payments" USING btree ("enquiry_id","received_at");--> statement-breakpoint
CREATE INDEX "enquiry_payments_status_idx" ON "enquiry_payments" USING btree ("status");--> statement-breakpoint
CREATE INDEX "enquiry_payments_vendor_id_idx" ON "enquiry_payments" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "enquiry_payments_received_at_idx" ON "enquiry_payments" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "vendor_cash_handovers_vendor_id_handed_over_at_idx" ON "vendor_cash_handovers" USING btree ("vendor_id","handed_over_at");--> statement-breakpoint
CREATE INDEX "vendor_cash_handovers_enquiry_id_idx" ON "vendor_cash_handovers" USING btree ("enquiry_id");--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "payment_receipt_seq" START WITH 1;--> statement-breakpoint
INSERT INTO "enquiry_payments" ("enquiry_id", "receipt_number", "kind", "amount_paise", "method", "received_at", "party", "handled_by_name", "note", "status", "recorded_by_role", "editable_until", "created_at", "updated_at")
SELECT "id", 'RCP-' || to_char("updated_at" AT TIME ZONE 'Asia/Kolkata', 'YYMM') || '-' || lpad(nextval('payment_receipt_seq')::text, 6, '0'), 'payment', "amount_paid_paise", 'other', "updated_at", 'agency', 'KrikoTrip', left(concat_ws(' · ', 'Opening balance', nullif(trim("payment_mode"), '')), 500), 'confirmed', 'admin', now(), now(), now()
FROM "enquiries"
WHERE "amount_paid_paise" > 0
ORDER BY "updated_at";--> statement-breakpoint
INSERT INTO "enquiry_payments" ("enquiry_id", "receipt_number", "kind", "amount_paise", "method", "received_at", "party", "handled_by_name", "note", "status", "recorded_by_role", "editable_until", "created_at", "updated_at")
SELECT "id", 'RCP-' || to_char("updated_at" AT TIME ZONE 'Asia/Kolkata', 'YYMM') || '-' || lpad(nextval('payment_receipt_seq')::text, 6, '0'), 'refund', "amount_paid_paise", 'other', "updated_at", 'agency', 'KrikoTrip', 'Opening balance refund', 'confirmed', 'admin', now(), now(), now()
FROM "enquiries"
WHERE "amount_paid_paise" > 0 AND "payment_status" = 'refunded'
ORDER BY "updated_at";
