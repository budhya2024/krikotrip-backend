CREATE TYPE "public"."review_created_by" AS ENUM('customer', 'admin');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('pending', 'approved', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."review_trip_type" AS ENUM('couple', 'family', 'friends', 'solo');--> statement-breakpoint
CREATE TABLE "review_helpful_votes" (
	"review_id" uuid NOT NULL,
	"voter_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_helpful_votes_review_id_voter_user_id_pk" PRIMARY KEY("review_id","voter_user_id")
);
--> statement-breakpoint
CREATE TABLE "review_media" (
	"review_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_media_review_id_media_id_pk" PRIMARY KEY("review_id","media_id")
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"package_id" uuid NOT NULL,
	"customer_user_id" uuid,
	"enquiry_id" uuid,
	"author_name" text NOT NULL,
	"author_location" text,
	"author_avatar_media_id" uuid,
	"author_avatar_url" text,
	"trip_type" "review_trip_type",
	"title" text,
	"comment" text NOT NULL,
	"rating" smallint NOT NULL,
	"status" "review_status" DEFAULT 'pending' NOT NULL,
	"show_on_package" boolean DEFAULT false NOT NULL,
	"show_on_home" boolean DEFAULT false NOT NULL,
	"verified_booking" boolean DEFAULT false NOT NULL,
	"admin_reply" text,
	"admin_replied_at" timestamp with time zone,
	"helpful_count" integer DEFAULT 0 NOT NULL,
	"created_by" "review_created_by" DEFAULT 'customer' NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_rating_range" CHECK ("reviews"."rating" >= 1 AND "reviews"."rating" <= 5),
	CONSTRAINT "review_visibility_approved_check" CHECK (("reviews"."show_on_package" = false AND "reviews"."show_on_home" = false) OR "reviews"."status" = 'approved')
);
--> statement-breakpoint
ALTER TABLE "review_helpful_votes" ADD CONSTRAINT "review_helpful_votes_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_media" ADD CONSTRAINT "review_media_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_media" ADD CONSTRAINT "review_media_media_id_media_assets_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_package_id_tour_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."tour_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_author_avatar_media_id_media_assets_id_fk" FOREIGN KEY ("author_avatar_media_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_helpful_votes_review_idx" ON "review_helpful_votes" USING btree ("review_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_customer_package_unique_idx" ON "reviews" USING btree ("customer_user_id","package_id") WHERE "reviews"."deleted_at" IS NULL AND "reviews"."customer_user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "reviews_package_status_idx" ON "reviews" USING btree ("package_id","status");--> statement-breakpoint
CREATE INDEX "reviews_show_on_home_idx" ON "reviews" USING btree ("show_on_home","status");--> statement-breakpoint
CREATE INDEX "reviews_created_at_idx" ON "reviews" USING btree ("created_at");