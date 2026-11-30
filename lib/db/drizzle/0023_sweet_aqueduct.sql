CREATE TABLE "site_configuration_template_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"applied_by" uuid,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_configuration_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_code" text NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"configuration" jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_configuration_templates_version_check" CHECK ("site_configuration_templates"."version" > 0),
	CONSTRAINT "site_configuration_templates_status_check" CHECK ("site_configuration_templates"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "site_setup_progress" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"current_step" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_setup_progress_location_id_unique" UNIQUE("location_id"),
	CONSTRAINT "site_setup_progress_step_check" CHECK ("site_setup_progress"."current_step" between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "legal_entity_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "business_registration_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "registered_address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "representative_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "representative_title" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "website_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "settlement_bank_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "settlement_account_holder" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "settlement_account_last4" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "settlement_branch" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "onboarding_status" text DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "onboarding_review_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configuration_template_applications" ADD CONSTRAINT "site_configuration_template_applications_template_id_site_configuration_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."site_configuration_templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_configuration_template_applications" ADD CONSTRAINT "site_configuration_template_applications_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_configuration_template_applications" ADD CONSTRAINT "site_configuration_template_applications_applied_by_app_users_id_fk" FOREIGN KEY ("applied_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_configuration_templates" ADD CONSTRAINT "site_configuration_templates_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_setup_progress" ADD CONSTRAINT "site_setup_progress_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_setup_progress" ADD CONSTRAINT "site_setup_progress_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_configuration_template_applications_location_idx" ON "site_configuration_template_applications" USING btree ("location_id","applied_at");--> statement-breakpoint
CREATE INDEX "site_configuration_template_applications_template_idx" ON "site_configuration_template_applications" USING btree ("template_id","applied_at");--> statement-breakpoint
CREATE UNIQUE INDEX "site_configuration_templates_code_version_unique" ON "site_configuration_templates" USING btree ("template_code","version");--> statement-breakpoint
CREATE INDEX "site_configuration_templates_status_created_idx" ON "site_configuration_templates" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_onboarding_status_check" CHECK ("partners"."onboarding_status" in ('draft', 'submitted', 'approved', 'returned'));--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_settlement_account_last4_check" CHECK ("partners"."settlement_account_last4" = '' or "partners"."settlement_account_last4" ~ '^[0-9]{4}$');