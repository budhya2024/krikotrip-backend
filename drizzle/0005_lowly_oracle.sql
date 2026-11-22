CREATE TYPE "public"."media_kind" AS ENUM('image', 'video', 'document');--> statement-breakpoint
CREATE TYPE "public"."media_purpose" AS ENUM('package', 'itinerary', 'blog_cover', 'blog_author', 'gallery', 'offer', 'theme', 'destination', 'video', 'video_thumbnail', 'avatar', 'review', 'vendor_document');--> statement-breakpoint
CREATE TYPE "public"."media_source" AS ENUM('storage', 'external');--> statement-breakpoint
CREATE TYPE "public"."media_status" AS ENUM('pending', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"source" "media_source" NOT NULL,
	"bucket" text,
	"object_key" text,
	"external_url" text,
	"kind" "media_kind" NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"width" integer,
	"height" integer,
	"duration_seconds" integer,
	"alt_text" text,
	"purpose" "media_purpose" NOT NULL,
	"status" "media_status" DEFAULT 'ready' NOT NULL,
	"uploaded_by_user_id" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "media_assets_source_valid_check" CHECK (("media_assets"."source" = 'storage' AND "media_assets"."object_key" IS NOT NULL) OR ("media_assets"."source" = 'external' AND "media_assets"."external_url" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "admin_profiles" ADD CONSTRAINT "admin_profiles_avatar_media_id_media_assets_id_fk" FOREIGN KEY ("avatar_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_avatar_media_id_media_assets_id_fk" FOREIGN KEY ("avatar_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;