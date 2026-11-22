CREATE TYPE "public"."gallery_aspect" AS ENUM('landscape', 'portrait', 'wide');--> statement-breakpoint
CREATE TABLE "gallery_categories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gallery_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "gallery_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title" text NOT NULL,
	"location" text,
	"category_id" uuid NOT NULL,
	"image_media_id" uuid NOT NULL,
	"aspect" "gallery_aspect" DEFAULT 'landscape' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "gallery_items" ADD CONSTRAINT "gallery_items_category_id_gallery_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."gallery_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_items" ADD CONSTRAINT "gallery_items_image_media_id_media_assets_id_fk" FOREIGN KEY ("image_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gallery_categories_slug_idx" ON "gallery_categories" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "gallery_categories_display_order_idx" ON "gallery_categories" USING btree ("display_order");--> statement-breakpoint
CREATE INDEX "gallery_items_category_id_idx" ON "gallery_items" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "gallery_items_display_order_idx" ON "gallery_items" USING btree ("display_order");--> statement-breakpoint
CREATE INDEX "gallery_items_is_active_idx" ON "gallery_items" USING btree ("is_active");