ALTER TABLE "gallery_items" DROP CONSTRAINT "gallery_items_category_id_gallery_categories_id_fk";
--> statement-breakpoint
DROP INDEX "gallery_items_category_id_idx";--> statement-breakpoint
DROP INDEX "gallery_items_display_order_idx";--> statement-breakpoint
ALTER TABLE "gallery_items" ALTER COLUMN "title" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "gallery_items_created_at_idx" ON "gallery_items" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "gallery_items" DROP COLUMN "category_id";--> statement-breakpoint
ALTER TABLE "gallery_items" DROP COLUMN "aspect";--> statement-breakpoint
ALTER TABLE "gallery_items" DROP COLUMN "display_order";--> statement-breakpoint
DROP TABLE "gallery_categories";--> statement-breakpoint
DROP TYPE "public"."gallery_aspect";
