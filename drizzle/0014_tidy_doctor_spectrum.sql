CREATE TYPE "public"."loyalty_entry_type" AS ENUM('reserve', 'release', 'commit', 'earn', 'adjust', 'expire');--> statement-breakpoint
CREATE TABLE "loyalty_ledger" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"customer_user_id" uuid NOT NULL,
	"enquiry_id" uuid,
	"entry_type" "loyalty_entry_type" NOT NULL,
	"points" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"note" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "loyalty_ledger" ADD CONSTRAINT "loyalty_ledger_customer_user_id_customer_profiles_user_id_fk" FOREIGN KEY ("customer_user_id") REFERENCES "public"."customer_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "loyalty_ledger_customer_idx" ON "loyalty_ledger" USING btree ("customer_user_id","created_at");--> statement-breakpoint
CREATE INDEX "loyalty_ledger_enquiry_idx" ON "loyalty_ledger" USING btree ("enquiry_id");