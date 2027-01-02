CREATE TABLE "franchise_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid,
	"applicant_type" text NOT NULL,
	"applicant_name" text NOT NULL,
	"contact_name" text NOT NULL,
	"contact_email" text DEFAULT '' NOT NULL,
	"contact_phone" text DEFAULT '' NOT NULL,
	"province_id" uuid,
	"investment_type" text NOT NULL,
	"planned_location_count" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"application_notes" text DEFAULT '' NOT NULL,
	"review_notes" text DEFAULT '' NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_applications_type_check" CHECK ("franchise_applications"."applicant_type" in ('company', 'individual')),
	CONSTRAINT "franchise_applications_status_check" CHECK ("franchise_applications"."status" in ('draft', 'submitted', 'needs_information', 'approved', 'rejected')),
	CONSTRAINT "franchise_applications_count_check" CHECK ("franchise_applications"."planned_location_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "franchise_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"application_id" uuid,
	"contract_number" text NOT NULL,
	"contract_type" text DEFAULT 'franchise' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"renewal_at" date,
	"committed_location_count" integer DEFAULT 0 NOT NULL,
	"development_rights" text DEFAULT '' NOT NULL,
	"terms_summary" text DEFAULT '' NOT NULL,
	"document_label" text DEFAULT '' NOT NULL,
	"document_reference" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_contracts_contract_number_unique" UNIQUE("contract_number"),
	CONSTRAINT "franchise_contracts_type_check" CHECK ("franchise_contracts"."contract_type" in ('franchise', 'renewal', 'amendment')),
	CONSTRAINT "franchise_contracts_status_check" CHECK ("franchise_contracts"."status" in ('draft', 'active', 'expired', 'terminated')),
	CONSTRAINT "franchise_contracts_committed_count_check" CHECK ("franchise_contracts"."committed_location_count" >= 0),
	CONSTRAINT "franchise_contracts_date_range_check" CHECK ("franchise_contracts"."effective_to" is null or "franchise_contracts"."effective_to" >= "franchise_contracts"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "franchise_territories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"scope_level" text NOT NULL,
	"province_id" uuid NOT NULL,
	"district_id" uuid,
	"ward_id" uuid,
	"territory_mode" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_territories_scope_level_check" CHECK ("franchise_territories"."scope_level" in ('province', 'district', 'ward')),
	CONSTRAINT "franchise_territories_scope_shape_check" CHECK ((
        "franchise_territories"."scope_level" = 'province' and "franchise_territories"."district_id" is null and "franchise_territories"."ward_id" is null
      ) or (
        "franchise_territories"."scope_level" = 'district' and "franchise_territories"."district_id" is not null and "franchise_territories"."ward_id" is null
      ) or (
        "franchise_territories"."scope_level" = 'ward' and "franchise_territories"."district_id" is not null and "franchise_territories"."ward_id" is not null
      )),
	CONSTRAINT "franchise_territories_mode_check" CHECK ("franchise_territories"."territory_mode" in ('exclusive', 'non_exclusive', 'requires_approval', 'open')),
	CONSTRAINT "franchise_territories_status_check" CHECK ("franchise_territories"."status" in ('active', 'suspended', 'expired')),
	CONSTRAINT "franchise_territories_date_range_check" CHECK ("franchise_territories"."effective_to" is null or "franchise_territories"."effective_to" >= "franchise_territories"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "franchise_applications" ADD CONSTRAINT "franchise_applications_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_applications" ADD CONSTRAINT "franchise_applications_province_id_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_applications" ADD CONSTRAINT "franchise_applications_reviewed_by_app_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_applications" ADD CONSTRAINT "franchise_applications_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_contracts" ADD CONSTRAINT "franchise_contracts_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_contracts" ADD CONSTRAINT "franchise_contracts_application_id_franchise_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."franchise_applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_contracts" ADD CONSTRAINT "franchise_contracts_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_contracts" ADD CONSTRAINT "franchise_contracts_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_territories" ADD CONSTRAINT "franchise_territories_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_territories" ADD CONSTRAINT "franchise_territories_contract_id_franchise_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."franchise_contracts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_territories" ADD CONSTRAINT "franchise_territories_province_id_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_territories" ADD CONSTRAINT "franchise_territories_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_territories" ADD CONSTRAINT "franchise_territories_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_territories" ADD CONSTRAINT "franchise_territories_district_province_fk" FOREIGN KEY ("district_id","province_id") REFERENCES "public"."districts"("id","province_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_territories" ADD CONSTRAINT "franchise_territories_ward_district_fk" FOREIGN KEY ("ward_id","district_id") REFERENCES "public"."wards"("id","district_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "franchise_applications_status_created_idx" ON "franchise_applications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "franchise_applications_partner_idx" ON "franchise_applications" USING btree ("partner_id","created_at");--> statement-breakpoint
CREATE INDEX "franchise_applications_province_status_idx" ON "franchise_applications" USING btree ("province_id","status");--> statement-breakpoint
CREATE INDEX "franchise_contracts_partner_status_idx" ON "franchise_contracts" USING btree ("partner_id","status");--> statement-breakpoint
CREATE INDEX "franchise_contracts_application_idx" ON "franchise_contracts" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "franchise_territories_partner_status_idx" ON "franchise_territories" USING btree ("partner_id","status");--> statement-breakpoint
CREATE INDEX "franchise_territories_province_dates_idx" ON "franchise_territories" USING btree ("province_id","effective_from","effective_to");--> statement-breakpoint
CREATE INDEX "franchise_territories_contract_idx" ON "franchise_territories" USING btree ("contract_id");