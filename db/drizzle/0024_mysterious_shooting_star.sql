CREATE TABLE "platform_wash_model_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model_code" text NOT NULL,
	"version" integer NOT NULL,
	"approval_status" text DEFAULT 'draft' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"configuration_snapshot" jsonb NOT NULL,
	"change_note" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_wash_model_versions_version_check" CHECK ("platform_wash_model_versions"."version" > 0),
	CONSTRAINT "platform_wash_model_versions_status_check" CHECK ("platform_wash_model_versions"."approval_status" in ('draft', 'submitted', 'approved', 'returned', 'superseded')),
	CONSTRAINT "platform_wash_model_versions_effective_dates_check" CHECK ("platform_wash_model_versions"."effective_to" is null or "platform_wash_model_versions"."effective_to" >= "platform_wash_model_versions"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "platform_wash_models" DROP CONSTRAINT "platform_wash_models_code_check";--> statement-breakpoint
ALTER TABLE "platform_wash_models" DROP CONSTRAINT "platform_wash_models_status_check";--> statement-breakpoint
ALTER TABLE "vehicle_type_profiles" DROP CONSTRAINT "vehicle_type_profiles_wash_models_check";--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "category" text DEFAULT 'wash' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "icon" text DEFAULT 'Droplets' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "estimated_duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "configuration_sections" text[] DEFAULT '{"vehicleTypes","facilityRequirements","bayRequirements","equipmentRequirements","serviceCompatibilities","programCompatibility","pricingRules","workflowTemplates","qcTemplates","integrationConfiguration"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "facility_requirements" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "program_codes" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "integration_configuration" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "approval_status" text DEFAULT 'approved' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "current_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "effective_from" date DEFAULT current_date NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "effective_to" date;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_wash_model_versions" ADD CONSTRAINT "platform_wash_model_versions_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_wash_model_versions" ADD CONSTRAINT "platform_wash_model_versions_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_wash_model_versions" ADD CONSTRAINT "platform_wash_model_versions_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_wash_model_versions_model_version_unique" ON "platform_wash_model_versions" USING btree ("model_code","version");--> statement-breakpoint
CREATE INDEX "platform_wash_model_versions_model_status_idx" ON "platform_wash_model_versions" USING btree ("model_code","approval_status","version");--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_approval_status_check" CHECK ("platform_wash_models"."approval_status" in ('draft', 'submitted', 'approved', 'returned'));--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_version_check" CHECK ("platform_wash_models"."current_version" > 0);--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_duration_check" CHECK ("platform_wash_models"."estimated_duration_minutes" is null or "platform_wash_models"."estimated_duration_minutes" > 0);--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_effective_dates_check" CHECK ("platform_wash_models"."effective_to" is null or "platform_wash_models"."effective_to" >= "platform_wash_models"."effective_from");--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_code_check" CHECK ("platform_wash_models"."model_code" ~ '^[A-Z0-9][A-Z0-9_-]{1,49}$');--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_status_check" CHECK ("platform_wash_models"."status" in ('draft', 'active', 'inactive', 'retired', 'suspended'));