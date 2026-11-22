CREATE TYPE "public"."faq_category" AS ENUM('general', 'booking_payments', 'cancellation_refund', 'permits_guidelines');--> statement-breakpoint
CREATE TYPE "public"."faq_scope" AS ENUM('general', 'contact');--> statement-breakpoint
CREATE TYPE "public"."revalidation_outbox_status" AS ENUM('pending', 'processing', 'completed', 'failed');--> statement-breakpoint
CREATE TABLE "faqs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"scope" "faq_scope" DEFAULT 'general' NOT NULL,
	"category" "faq_category" DEFAULT 'general' NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "home_offers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title" text NOT NULL,
	"badge_label" text,
	"photo_media_id" uuid NOT NULL,
	"link_url" text NOT NULL,
	"valid_from" date,
	"valid_until" date,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "revalidation_outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tags" text[] NOT NULL,
	"status" "revalidation_outbox_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trending_videos" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title" text NOT NULL,
	"destination_id" uuid,
	"video_media_id" uuid,
	"video_url" text,
	"thumbnail_media_id" uuid,
	"thumbnail_url" text,
	"duration_seconds" integer,
	"views_label" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "home_offers" ADD CONSTRAINT "home_offers_photo_media_id_media_assets_id_fk" FOREIGN KEY ("photo_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trending_videos" ADD CONSTRAINT "trending_videos_destination_id_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."destinations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trending_videos" ADD CONSTRAINT "trending_videos_video_media_id_media_assets_id_fk" FOREIGN KEY ("video_media_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trending_videos" ADD CONSTRAINT "trending_videos_thumbnail_media_id_media_assets_id_fk" FOREIGN KEY ("thumbnail_media_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "faqs_scope_idx" ON "faqs" USING btree ("scope");--> statement-breakpoint
CREATE INDEX "faqs_category_idx" ON "faqs" USING btree ("category");--> statement-breakpoint
CREATE INDEX "faqs_display_order_idx" ON "faqs" USING btree ("display_order");--> statement-breakpoint
CREATE INDEX "faqs_is_active_idx" ON "faqs" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "home_offers_display_order_idx" ON "home_offers" USING btree ("display_order");--> statement-breakpoint
CREATE INDEX "home_offers_is_active_idx" ON "home_offers" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "revalidation_outbox_status_attempt_idx" ON "revalidation_outbox" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "trending_videos_display_order_idx" ON "trending_videos" USING btree ("display_order");--> statement-breakpoint
CREATE INDEX "trending_videos_is_active_idx" ON "trending_videos" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "trending_videos_destination_id_idx" ON "trending_videos" USING btree ("destination_id");