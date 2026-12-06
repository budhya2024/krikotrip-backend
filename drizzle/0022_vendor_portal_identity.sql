ALTER TYPE "public"."auth_audience" ADD VALUE 'vendor';--> statement-breakpoint
ALTER TABLE "vendor_members" ALTER COLUMN "user_id" SET DATA TYPE uuid USING "user_id"::uuid;--> statement-breakpoint
ALTER TABLE "vendor_members" ADD CONSTRAINT "vendor_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vendor_members_user_id_idx" ON "vendor_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_members_active_user_idx" ON "vendor_members" USING btree ("user_id") WHERE "vendor_members"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_members_invite_token_hash_idx" ON "vendor_members" USING btree ("invite_token_hash");