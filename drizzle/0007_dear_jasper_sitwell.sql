CREATE TYPE "public"."package_category" AS ENUM('adventure', 'luxury', 'honeymoon', 'family', 'cultural');--> statement-breakpoint
CREATE TYPE "public"."package_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."travel_type" AS ENUM('couple', 'family', 'honeymoon', 'leisure', 'adventure', 'group');--> statement-breakpoint
CREATE TABLE "itinerary_day_media" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"itinerary_day_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "itinerary_days" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"package_id" uuid NOT NULL,
	"day_number" integer NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"transport" text,
	"meals" text,
	"stay" text,
	"activities" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "package_faqs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"package_id" uuid NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "package_media" (
	"package_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "package_media_package_id_media_id_pk" PRIMARY KEY("package_id","media_id")
);
--> statement-breakpoint
CREATE TABLE "package_themes" (
	"package_id" uuid NOT NULL,
	"theme_id" uuid NOT NULL,
	CONSTRAINT "package_themes_package_id_theme_id_pk" PRIMARY KEY("package_id","theme_id")
);
--> statement-breakpoint
CREATE TABLE "tour_packages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"destination_id" uuid NOT NULL,
	"location_label" text NOT NULL,
	"country" text DEFAULT 'India' NOT NULL,
	"days" integer NOT NULL,
	"nights" integer NOT NULL,
	"travel_type" "travel_type" NOT NULL,
	"category" "package_category" NOT NULL,
	"price_paise" bigint NOT NULL,
	"original_price_paise" bigint,
	"seats_available" integer DEFAULT 10 NOT NULL,
	"status" "package_status" DEFAULT 'draft' NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"featured_rank" integer,
	"badge_label" text,
	"short_description" text NOT NULL,
	"overview" text NOT NULL,
	"highlights" text[] DEFAULT '{}'::text[] NOT NULL,
	"inclusions" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclusions" text[] DEFAULT '{}'::text[] NOT NULL,
	"hotel_name" text,
	"hotel_stars" smallint,
	"hotel_room" text,
	"hotel_amenities" text[] DEFAULT '{}'::text[] NOT NULL,
	"trip_facts" jsonb,
	"cover_media_id" uuid,
	"rating_avg" numeric(3, 2) DEFAULT '0.00' NOT NULL,
	"reviews_count" integer DEFAULT 0 NOT NULL,
	"rating_distribution" jsonb DEFAULT '{"1":0,"2":0,"3":0,"4":0,"5":0}'::jsonb NOT NULL,
	"popularity_score" numeric(10, 2) GENERATED ALWAYS AS (rating_avg * reviews_count) STORED,
	"seo_title" text,
	"meta_description" text,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce("title", '')), 'A') || setweight(to_tsvector('english', coalesce("location_label", '')), 'B') || setweight(to_tsvector('english', coalesce("short_description", '')), 'C')) STORED,
	"published_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_packages_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "itinerary_day_media" ADD CONSTRAINT "itinerary_day_media_itinerary_day_id_itinerary_days_id_fk" FOREIGN KEY ("itinerary_day_id") REFERENCES "public"."itinerary_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_day_media" ADD CONSTRAINT "itinerary_day_media_media_id_media_assets_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_days" ADD CONSTRAINT "itinerary_days_package_id_tour_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."tour_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_faqs" ADD CONSTRAINT "package_faqs_package_id_tour_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."tour_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_media" ADD CONSTRAINT "package_media_package_id_tour_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."tour_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_media" ADD CONSTRAINT "package_media_media_id_media_assets_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_themes" ADD CONSTRAINT "package_themes_package_id_tour_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."tour_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_themes" ADD CONSTRAINT "package_themes_theme_id_travel_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."travel_themes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_packages" ADD CONSTRAINT "tour_packages_destination_id_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."destinations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_packages" ADD CONSTRAINT "tour_packages_cover_media_id_media_assets_id_fk" FOREIGN KEY ("cover_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "itinerary_days_package_day_idx" ON "itinerary_days" USING btree ("package_id","day_number");--> statement-breakpoint
CREATE INDEX "tour_packages_status_dest_idx" ON "tour_packages" USING btree ("status","destination_id");--> statement-breakpoint
CREATE INDEX "tour_packages_status_type_idx" ON "tour_packages" USING btree ("status","travel_type");--> statement-breakpoint
CREATE INDEX "tour_packages_status_price_idx" ON "tour_packages" USING btree ("status","price_paise");--> statement-breakpoint
CREATE INDEX "tour_packages_status_featured_idx" ON "tour_packages" USING btree ("status","is_featured","featured_rank");--> statement-breakpoint
CREATE INDEX "tour_packages_search_vector_idx" ON "tour_packages" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "tour_packages_title_trgm_idx" ON "tour_packages" USING gin ("title" gin_trgm_ops);