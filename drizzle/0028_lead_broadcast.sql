CREATE TYPE "public"."enquiry_vendor_offer_status" AS ENUM('open', 'declined', 'accepted', 'closed', 'cancelled', 'removed');--> statement-breakpoint
CREATE TABLE "enquiry_vendor_offers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enquiry_id" uuid NOT NULL,
	"vendor_id" uuid NOT NULL,
	"status" "enquiry_vendor_offer_status" DEFAULT 'open' NOT NULL,
	"note" text,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	"assigned_by_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "system_settings" ADD COLUMN "vendor_cancel_cutoff_days" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "enquiry_vendor_offers" ADD CONSTRAINT "enquiry_vendor_offers_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_vendor_offers" ADD CONSTRAINT "enquiry_vendor_offers_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "enquiry_vendor_offers_enquiry_vendor_idx" ON "enquiry_vendor_offers" USING btree ("enquiry_id","vendor_id");--> statement-breakpoint
CREATE INDEX "enquiry_vendor_offers_vendor_status_idx" ON "enquiry_vendor_offers" USING btree ("vendor_id","status");--> statement-breakpoint
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_vendor_cancel_cutoff_days_check" CHECK ("system_settings"."vendor_cancel_cutoff_days" BETWEEN 0 AND 30);--> statement-breakpoint
INSERT INTO "enquiry_vendor_offers" ("enquiry_id", "vendor_id", "status", "note", "sent_at", "responded_at")
SELECT
  e."id",
  e."assigned_vendor_id",
  CASE e."vendor_lead_status"
    WHEN 'sent_to_vendor' THEN 'open'
    WHEN 'accepted' THEN 'accepted'
    ELSE 'declined'
  END::"enquiry_vendor_offer_status",
  CASE WHEN e."vendor_lead_status" = 'declined' THEN e."vendor_response_note" END,
  COALESCE(e."vendor_assigned_at", e."created_at"),
  CASE WHEN e."vendor_lead_status" IN ('accepted', 'declined') THEN e."vendor_responded_at" END
FROM "enquiries" e
INNER JOIN "vendors" v ON v."id" = e."assigned_vendor_id"
WHERE e."deleted_at" IS NULL
  AND e."assigned_vendor_id" IS NOT NULL
  AND e."vendor_lead_status" IN ('sent_to_vendor', 'accepted', 'declined')
  AND (
    e."vendor_lead_status" <> 'sent_to_vendor'
    OR (
      v."deleted_at" IS NULL
      AND v."status" = 'active'
      AND v."portal_access"
      AND EXISTS (
        SELECT 1 FROM "vendor_territories" t
        WHERE t."vendor_id" = v."id" AND t."destination_id" = e."destination_id"
      )
    )
  );--> statement-breakpoint
UPDATE "enquiries"
SET "assigned_vendor_id" = NULL
WHERE "deleted_at" IS NULL
  AND "assigned_vendor_id" IS NOT NULL
  AND "vendor_lead_status" = 'sent_to_vendor';--> statement-breakpoint
UPDATE "enquiries"
SET "vendor_lead_status" = 'unassigned', "assigned_vendor_id" = NULL
WHERE "deleted_at" IS NULL
  AND "assigned_vendor_id" IS NOT NULL
  AND "vendor_lead_status" = 'declined';--> statement-breakpoint
UPDATE "enquiries" e
SET "vendor_lead_status" = 'unassigned'
WHERE e."deleted_at" IS NULL
  AND e."vendor_lead_status" = 'sent_to_vendor'
  AND NOT EXISTS (
    SELECT 1 FROM "enquiry_vendor_offers" o
    WHERE o."enquiry_id" = e."id" AND o."status" = 'open'
  );
