CREATE TABLE "administrative_provinces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"administrative_version_id" uuid NOT NULL,
	"province_code" text NOT NULL,
	"province_name" text NOT NULL,
	"province_name_en" text,
	"administrative_type" text NOT NULL,
	"region_code" text,
	"region_name" text,
	"center_latitude" numeric(10, 7),
	"center_longitude" numeric(10, 7),
	"boundary_geojson" jsonb,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "administrative_provinces_type_check" CHECK ("administrative_provinces"."administrative_type" in ('province', 'municipality')),
	CONSTRAINT "administrative_provinces_status_check" CHECK ("administrative_provinces"."status" in ('active', 'inactive')),
	CONSTRAINT "administrative_provinces_coordinates_check" CHECK (("administrative_provinces"."center_latitude" is null and "administrative_provinces"."center_longitude" is null) or ("administrative_provinces"."center_latitude" between -90 and 90 and "administrative_provinces"."center_longitude" between -180 and 180)),
	CONSTRAINT "administrative_provinces_date_range_check" CHECK ("administrative_provinces"."effective_to" is null or "administrative_provinces"."effective_to" >= "administrative_provinces"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "administrative_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_code" text NOT NULL,
	"version_name" text NOT NULL,
	"source_name" text DEFAULT '' NOT NULL,
	"source_reference" text DEFAULT '' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'draft' NOT NULL,
	"imported_at" timestamp with time zone,
	"imported_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "administrative_versions_version_code_unique" UNIQUE("version_code"),
	CONSTRAINT "administrative_versions_status_check" CHECK ("administrative_versions"."status" in ('draft', 'active', 'archived')),
	CONSTRAINT "administrative_versions_date_range_check" CHECK ("administrative_versions"."effective_to" is null or "administrative_versions"."effective_to" >= "administrative_versions"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "administrative_wards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"administrative_version_id" uuid NOT NULL,
	"province_id" uuid NOT NULL,
	"ward_code" text NOT NULL,
	"ward_name" text NOT NULL,
	"ward_name_en" text,
	"administrative_type" text NOT NULL,
	"center_latitude" numeric(10, 7),
	"center_longitude" numeric(10, 7),
	"boundary_geojson" jsonb,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "administrative_wards_type_check" CHECK ("administrative_wards"."administrative_type" in ('ward', 'commune', 'special_zone')),
	CONSTRAINT "administrative_wards_status_check" CHECK ("administrative_wards"."status" in ('active', 'inactive')),
	CONSTRAINT "administrative_wards_coordinates_check" CHECK (("administrative_wards"."center_latitude" is null and "administrative_wards"."center_longitude" is null) or ("administrative_wards"."center_latitude" between -90 and 90 and "administrative_wards"."center_longitude" between -180 and 180)),
	CONSTRAINT "administrative_wards_date_range_check" CHECK ("administrative_wards"."effective_to" is null or "administrative_wards"."effective_to" >= "administrative_wards"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "partner_territories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"territory_id" uuid,
	"province_id" uuid,
	"coverage_type" text NOT NULL,
	"approval_status" text DEFAULT 'draft' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_territories_scope_check" CHECK (("partner_territories"."territory_id" is not null and "partner_territories"."province_id" is null) or ("partner_territories"."territory_id" is null and "partner_territories"."province_id" is not null)),
	CONSTRAINT "partner_territories_coverage_type_check" CHECK ("partner_territories"."coverage_type" in ('development', 'operation', 'both')),
	CONSTRAINT "partner_territories_approval_status_check" CHECK ("partner_territories"."approval_status" in ('draft', 'pending', 'approved', 'rejected', 'expired')),
	CONSTRAINT "partner_territories_date_range_check" CHECK ("partner_territories"."effective_to" is null or "partner_territories"."effective_to" >= "partner_territories"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "province_performance_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"province_id" uuid NOT NULL,
	"snapshot_date" date NOT NULL,
"total_partners" bigint DEFAULT 0 NOT NULL,
"active_partners" bigint DEFAULT 0 NOT NULL,
"total_sites" bigint DEFAULT 0 NOT NULL,
"active_sites" bigint DEFAULT 0 NOT NULL,
"total_bays" bigint DEFAULT 0 NOT NULL,
"total_customers" bigint DEFAULT 0 NOT NULL,
"total_vehicles" bigint DEFAULT 0 NOT NULL,
"total_orders" bigint DEFAULT 0 NOT NULL,
	"gross_order_value" numeric(18, 2) DEFAULT '0' NOT NULL,
	"discount_amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"refund_amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"collected_amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"administrative_version_id" uuid NOT NULL,
	"province_id" uuid NOT NULL,
	"ward_id" uuid,
	"address_line" text NOT NULL,
	"postal_code" text,
	"latitude" numeric(10, 7),
	"longitude" numeric(10, 7),
	"google_maps_url" text,
	"is_primary" boolean DEFAULT true NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_addresses_coordinates_check" CHECK (("site_addresses"."latitude" is null and "site_addresses"."longitude" is null) or ("site_addresses"."latitude" between -90 and 90 and "site_addresses"."longitude" between -180 and 180)),
	CONSTRAINT "site_addresses_date_range_check" CHECK ("site_addresses"."effective_to" is null or "site_addresses"."effective_to" >= "site_addresses"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "territories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"territory_code" text NOT NULL,
	"territory_name" text NOT NULL,
	"territory_name_en" text,
	"territory_type" text NOT NULL,
	"parent_territory_id" uuid,
	"description" text DEFAULT '' NOT NULL,
	"manager_user_id" uuid,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "territories_territory_code_unique" UNIQUE("territory_code"),
	CONSTRAINT "territories_type_check" CHECK ("territories"."territory_type" in ('national', 'region', 'province', 'custom')),
	CONSTRAINT "territories_status_check" CHECK ("territories"."status" in ('draft', 'active', 'inactive')),
	CONSTRAINT "territories_date_range_check" CHECK ("territories"."effective_to" is null or "territories"."effective_to" >= "territories"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "territory_provinces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"territory_id" uuid NOT NULL,
	"province_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "territory_provinces_date_range_check" CHECK ("territory_provinces"."effective_to" is null or "territory_provinces"."effective_to" >= "territory_provinces"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "territory_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"territory_id" uuid NOT NULL,
	"old_status" text,
	"new_status" text NOT NULL,
	"change_reason" text DEFAULT '' NOT NULL,
	"changed_by" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "territory_user_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"territory_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"assignment_role" text NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"is_primary" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "territory_user_assignments_role_check" CHECK ("territory_user_assignments"."assignment_role" in ('territory_manager', 'supervisor', 'viewer')),
	CONSTRAINT "territory_user_assignments_status_check" CHECK ("territory_user_assignments"."status" in ('active', 'inactive')),
	CONSTRAINT "territory_user_assignments_date_range_check" CHECK ("territory_user_assignments"."effective_to" is null or "territory_user_assignments"."effective_to" >= "territory_user_assignments"."effective_from")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "administrative_provinces_version_id_unique" ON "administrative_provinces" USING btree ("administrative_version_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "administrative_wards_id_province_unique" ON "administrative_wards" USING btree ("id","province_id");
--> statement-breakpoint
ALTER TABLE "administrative_provinces" ADD CONSTRAINT "administrative_provinces_administrative_version_id_administrative_versions_id_fk" FOREIGN KEY ("administrative_version_id") REFERENCES "public"."administrative_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "administrative_versions" ADD CONSTRAINT "administrative_versions_imported_by_app_users_id_fk" FOREIGN KEY ("imported_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "administrative_wards" ADD CONSTRAINT "administrative_wards_version_province_fk" FOREIGN KEY ("administrative_version_id","province_id") REFERENCES "public"."administrative_provinces"("administrative_version_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_territories" ADD CONSTRAINT "partner_territories_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_territories" ADD CONSTRAINT "partner_territories_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_territories" ADD CONSTRAINT "partner_territories_province_id_administrative_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."administrative_provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_territories" ADD CONSTRAINT "partner_territories_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "province_performance_snapshots" ADD CONSTRAINT "province_performance_snapshots_province_id_administrative_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."administrative_provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_site_id_locations_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_version_province_fk" FOREIGN KEY ("administrative_version_id","province_id") REFERENCES "public"."administrative_provinces"("administrative_version_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_ward_province_fk" FOREIGN KEY ("ward_id","province_id") REFERENCES "public"."administrative_wards"("id","province_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territories" ADD CONSTRAINT "territories_manager_user_id_app_users_id_fk" FOREIGN KEY ("manager_user_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territories" ADD CONSTRAINT "territories_parent_fk" FOREIGN KEY ("parent_territory_id") REFERENCES "public"."territories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territory_provinces" ADD CONSTRAINT "territory_provinces_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territory_provinces" ADD CONSTRAINT "territory_provinces_province_id_administrative_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."administrative_provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territory_status_history" ADD CONSTRAINT "territory_status_history_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territory_status_history" ADD CONSTRAINT "territory_status_history_changed_by_app_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territory_user_assignments" ADD CONSTRAINT "territory_user_assignments_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "territory_user_assignments" ADD CONSTRAINT "territory_user_assignments_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "administrative_provinces_version_code_unique" ON "administrative_provinces" USING btree ("administrative_version_id","province_code");--> statement-breakpoint
CREATE INDEX "administrative_provinces_version_name_idx" ON "administrative_provinces" USING btree ("administrative_version_id","province_name");--> statement-breakpoint
CREATE INDEX "administrative_versions_status_idx" ON "administrative_versions" USING btree ("status","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "administrative_wards_version_code_unique" ON "administrative_wards" USING btree ("administrative_version_id","ward_code");--> statement-breakpoint
CREATE INDEX "administrative_wards_province_status_idx" ON "administrative_wards" USING btree ("province_id","status");--> statement-breakpoint
CREATE INDEX "partner_territories_partner_status_idx" ON "partner_territories" USING btree ("partner_id","approval_status");--> statement-breakpoint
CREATE INDEX "partner_territories_province_dates_idx" ON "partner_territories" USING btree ("province_id","effective_from","effective_to");--> statement-breakpoint
CREATE UNIQUE INDEX "province_performance_snapshots_date_unique" ON "province_performance_snapshots" USING btree ("province_id","snapshot_date");--> statement-breakpoint
CREATE INDEX "province_performance_snapshots_date_idx" ON "province_performance_snapshots" USING btree ("snapshot_date");--> statement-breakpoint
CREATE INDEX "site_addresses_site_dates_idx" ON "site_addresses" USING btree ("site_id","effective_from","effective_to");--> statement-breakpoint
CREATE UNIQUE INDEX "site_addresses_current_primary_unique" ON "site_addresses" USING btree ("site_id") WHERE "site_addresses"."is_primary" = true and "site_addresses"."effective_to" is null;--> statement-breakpoint
CREATE INDEX "territories_parent_status_idx" ON "territories" USING btree ("parent_territory_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "territory_provinces_assignment_unique" ON "territory_provinces" USING btree ("territory_id","province_id","effective_from");--> statement-breakpoint
CREATE INDEX "territory_provinces_province_dates_idx" ON "territory_provinces" USING btree ("province_id","effective_from","effective_to");--> statement-breakpoint
CREATE INDEX "territory_status_history_lookup_idx" ON "territory_status_history" USING btree ("territory_id","changed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "territory_user_assignments_pair_start_unique" ON "territory_user_assignments" USING btree ("territory_id","user_id","effective_from");--> statement-breakpoint
CREATE INDEX "territory_user_assignments_user_status_idx" ON "territory_user_assignments" USING btree ("user_id","status");