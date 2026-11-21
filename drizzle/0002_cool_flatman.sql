CREATE TYPE "public"."loyalty_tier" AS ENUM('silver_explorer', 'gold_explorer', 'platinum_elite');--> statement-breakpoint
CREATE TABLE "customer_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"phone_country_code" text,
	"phone" text,
	"phone_verified_at" timestamp with time zone,
	"location" text,
	"bio" text,
	"avatar_media_id" uuid,
	"loyalty_points_balance" integer DEFAULT 0 NOT NULL,
	"loyalty_points_lifetime" integer DEFAULT 0 NOT NULL,
	"tier" "loyalty_tier" DEFAULT 'silver_explorer' NOT NULL,
	"profile_completed_at" timestamp with time zone,
	"marketing_opt_in" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_profiles_loyalty_balance_check" CHECK ("customer_profiles"."loyalty_points_balance" >= 0)
);
