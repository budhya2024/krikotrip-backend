UPDATE "coupons" SET "code" = "code" || '__DELETED_' || upper(right(replace("id"::text, '-', ''), 12)), "is_active" = false WHERE "deleted_at" IS NOT NULL AND "code" NOT LIKE '%\_\_DELETED\_%';
