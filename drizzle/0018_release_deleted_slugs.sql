UPDATE "blog_posts" SET "slug" = regexp_replace(left("slug", 90), '-+$', '') || '-deleted-' || right(replace("id"::text, '-', ''), 12) WHERE "deleted_at" IS NOT NULL AND "slug" NOT LIKE '%-deleted-%';
--> statement-breakpoint
UPDATE "destinations" SET "slug" = regexp_replace(left("slug", 90), '-+$', '') || '-deleted-' || right(replace("id"::text, '-', ''), 12) WHERE "deleted_at" IS NOT NULL AND "slug" NOT LIKE '%-deleted-%';
--> statement-breakpoint
UPDATE "tour_packages" SET "slug" = regexp_replace(left("slug", 90), '-+$', '') || '-deleted-' || right(replace("id"::text, '-', ''), 12) WHERE "deleted_at" IS NOT NULL AND "slug" NOT LIKE '%-deleted-%';
