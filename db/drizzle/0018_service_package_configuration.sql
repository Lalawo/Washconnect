CREATE TABLE "service_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_code" text NOT NULL,
	"category_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"parent_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_categories_category_code_unique" UNIQUE("category_code"),
	CONSTRAINT "service_categories_status_check" CHECK ("service_categories"."status" in ('active', 'suspended')),
	CONSTRAINT "service_categories_sort_order_check" CHECK ("service_categories"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_master_details" (
	"catalog_item_id" uuid PRIMARY KEY NOT NULL,
	"category_id" uuid,
	"english_name" text DEFAULT '' NOT NULL,
	"short_name" text DEFAULT '' NOT NULL,
	"customer_description" text DEFAULT '' NOT NULL,
	"image_url" text DEFAULT '' NOT NULL,
	"service_type" text DEFAULT 'primary' NOT NULL,
	"service_group" text DEFAULT 'wash' NOT NULL,
	"is_standalone" boolean DEFAULT true NOT NULL,
	"is_package_eligible" boolean DEFAULT true NOT NULL,
	"is_customer_selectable" boolean DEFAULT true NOT NULL,
	"requires_staff" boolean DEFAULT true NOT NULL,
	"requires_bay" boolean DEFAULT true NOT NULL,
	"requires_equipment" boolean DEFAULT false NOT NULL,
	"requires_appointment" boolean DEFAULT false NOT NULL,
	"requires_qc" boolean DEFAULT false NOT NULL,
	"standard_duration_minutes" integer,
	"minimum_duration_minutes" integer,
	"maximum_duration_minutes" integer,
	"required_staff_count" integer DEFAULT 1 NOT NULL,
	"required_skill_level" text DEFAULT 'standard' NOT NULL,
	"operation_method" text DEFAULT 'manual' NOT NULL,
	"safety_instructions" text DEFAULT '' NOT NULL,
	"customer_instructions" text DEFAULT '' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"effective_from" date,
	"effective_to" date,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_master_details_type_check" CHECK ("service_master_details"."service_type" in ('primary', 'add_on', 'other')),
	CONSTRAINT "service_master_details_group_check" CHECK ("service_master_details"."service_group" in ('wash', 'care', 'detailing', 'other')),
	CONSTRAINT "service_master_details_operation_check" CHECK ("service_master_details"."operation_method" in ('manual', 'automatic', 'mixed')),
	CONSTRAINT "service_master_details_duration_check" CHECK (
      ("service_master_details"."standard_duration_minutes" is null or "service_master_details"."standard_duration_minutes" > 0) and
      ("service_master_details"."minimum_duration_minutes" is null or "service_master_details"."minimum_duration_minutes" > 0) and
      ("service_master_details"."maximum_duration_minutes" is null or "service_master_details"."maximum_duration_minutes" > 0) and
      ("service_master_details"."minimum_duration_minutes" is null or "service_master_details"."maximum_duration_minutes" is null or "service_master_details"."minimum_duration_minutes" <= "service_master_details"."maximum_duration_minutes")
    ),
	CONSTRAINT "service_master_details_staff_count_check" CHECK ("service_master_details"."required_staff_count" >= 0),
	CONSTRAINT "service_master_details_version_check" CHECK ("service_master_details"."version" > 0),
	CONSTRAINT "service_master_details_effective_dates_check" CHECK ("service_master_details"."effective_to" is null or "service_master_details"."effective_from" is null or "service_master_details"."effective_to" >= "service_master_details"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "service_addons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"addon_code" text NOT NULL,
	"addon_name" text NOT NULL,
	"english_name" text DEFAULT '' NOT NULL,
	"category_id" uuid,
	"description" text DEFAULT '' NOT NULL,
	"image_url" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"duration_minutes" integer,
	"requires_staff" boolean DEFAULT true NOT NULL,
	"requires_bay" boolean DEFAULT false NOT NULL,
	"requires_equipment" boolean DEFAULT false NOT NULL,
	"requires_qc" boolean DEFAULT false NOT NULL,
	"default_price" numeric(18, 2) DEFAULT '0' NOT NULL,
	"pricing_method" text DEFAULT 'fixed' NOT NULL,
	"allow_discount" boolean DEFAULT true NOT NULL,
	"package_eligible" boolean DEFAULT true NOT NULL,
	"is_optional" boolean DEFAULT true NOT NULL,
	"is_mandatory" boolean DEFAULT false NOT NULL,
	"max_quantity" integer DEFAULT 1 NOT NULL,
	"selection_stage" text DEFAULT 'order' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_addons_addon_code_unique" UNIQUE("addon_code"),
	CONSTRAINT "service_addons_status_check" CHECK ("service_addons"."status" in ('active', 'suspended')),
	CONSTRAINT "service_addons_duration_check" CHECK ("service_addons"."duration_minutes" is null or "service_addons"."duration_minutes" > 0),
	CONSTRAINT "service_addons_price_check" CHECK ("service_addons"."default_price" >= 0),
	CONSTRAINT "service_addons_quantity_check" CHECK ("service_addons"."max_quantity" > 0),
	CONSTRAINT "service_addons_selection_stage_check" CHECK ("service_addons"."selection_stage" in ('checkin', 'order', 'operation')),
	CONSTRAINT "service_addons_pricing_method_check" CHECK ("service_addons"."pricing_method" in ('fixed', 'per_minute', 'per_unit')),
	CONSTRAINT "service_addons_optional_mandatory_check" CHECK (not ("service_addons"."is_optional" and "service_addons"."is_mandatory"))
);
--> statement-breakpoint
CREATE TABLE "service_addon_compatibilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"addon_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"rule" text DEFAULT 'allowed' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_addon_compatibilities_rule_check" CHECK ("service_addon_compatibilities"."rule" in ('allowed', 'excluded'))
);
--> statement-breakpoint
CREATE TABLE "service_addon_model_compatibilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"addon_id" uuid NOT NULL,
	"platform_model_code" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_addon_vehicle_compatibilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"addon_id" uuid NOT NULL,
	"vehicle_type_code" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_package_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer NOT NULL,
	"service_id" uuid,
	"addon_id" uuid,
	"item_code" text NOT NULL,
	"item_name_snapshot" text NOT NULL,
	"quantity" integer NOT NULL,
	"quantity_unit" text DEFAULT 'visit' NOT NULL,
	"redemption_mode" text DEFAULT 'per_service' NOT NULL,
	"max_quantity_per_order" integer DEFAULT 1 NOT NULL,
	"is_optional" boolean DEFAULT false NOT NULL,
	"is_required" boolean DEFAULT true NOT NULL,
	"validity_days" integer,
	"price_allocation" numeric(18, 2) DEFAULT '0' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_package_items_exactly_one_catalog_item_check" CHECK (("service_package_items"."service_id" is not null) <> ("service_package_items"."addon_id" is not null)),
	CONSTRAINT "service_package_items_quantity_check" CHECK ("service_package_items"."quantity" > 0 and "service_package_items"."max_quantity_per_order" > 0),
	CONSTRAINT "service_package_items_validity_check" CHECK ("service_package_items"."validity_days" is null or "service_package_items"."validity_days" > 0),
	CONSTRAINT "service_package_items_price_check" CHECK ("service_package_items"."price_allocation" >= 0),
	CONSTRAINT "service_package_items_sort_order_check" CHECK ("service_package_items"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_package_price_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer NOT NULL,
	"price" numeric(18, 2) NOT NULL,
	"currency" text DEFAULT 'VND' NOT NULL,
	"effective_from" date DEFAULT CURRENT_DATE NOT NULL,
	"effective_to" date,
	"change_reason" text DEFAULT '' NOT NULL,
	"changed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner_package_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"partner_id" uuid NOT NULL,
	"package_id" integer NOT NULL,
	"sales_enabled" boolean DEFAULT false NOT NULL,
	"redemption_enabled" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"review_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_package_assignments_status_check" CHECK ("partner_package_assignments"."status" in ('draft', 'submitted', 'under_review', 'needs_revision', 'approved', 'active', 'suspended', 'rejected', 'expired')),
	CONSTRAINT "partner_package_assignments_permission_check" CHECK ("partner_package_assignments"."sales_enabled" or "partner_package_assignments"."redemption_enabled"),
	CONSTRAINT "partner_package_assignments_date_check" CHECK ("partner_package_assignments"."effective_to" is null or "partner_package_assignments"."effective_to" >= "partner_package_assignments"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "site_package_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"partner_assignment_id" integer NOT NULL,
	"location_id" uuid NOT NULL,
	"sales_enabled" boolean DEFAULT false NOT NULL,
	"redemption_enabled" boolean DEFAULT false NOT NULL,
	"selling_price_override" numeric(18, 2),
	"status" text DEFAULT 'draft' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"review_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_package_assignments_status_check" CHECK ("site_package_assignments"."status" in ('draft', 'submitted', 'under_review', 'needs_revision', 'approved', 'active', 'suspended', 'rejected', 'expired')),
	CONSTRAINT "site_package_assignments_permission_check" CHECK ("site_package_assignments"."sales_enabled" or "site_package_assignments"."redemption_enabled"),
	CONSTRAINT "site_package_assignments_price_check" CHECK ("site_package_assignments"."selling_price_override" is null or "site_package_assignments"."selling_price_override" >= 0),
	CONSTRAINT "site_package_assignments_date_check" CHECK ("site_package_assignments"."effective_to" is null or "site_package_assignments"."effective_to" >= "site_package_assignments"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "service_categories" ADD CONSTRAINT "service_categories_parent_id_service_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."service_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_master_details" ADD CONSTRAINT "service_master_details_catalog_item_id_service_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_master_details" ADD CONSTRAINT "service_master_details_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_addons" ADD CONSTRAINT "service_addons_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_addon_compatibilities" ADD CONSTRAINT "service_addon_compatibilities_addon_id_service_addons_id_fk" FOREIGN KEY ("addon_id") REFERENCES "public"."service_addons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_addon_compatibilities" ADD CONSTRAINT "service_addon_compatibilities_service_id_service_catalog_items_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_addon_model_compatibilities" ADD CONSTRAINT "service_addon_model_compatibilities_addon_id_service_addons_id_fk" FOREIGN KEY ("addon_id") REFERENCES "public"."service_addons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_addon_model_compatibilities" ADD CONSTRAINT "service_addon_model_compatibilities_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_addon_vehicle_compatibilities" ADD CONSTRAINT "service_addon_vehicle_compatibilities_addon_id_service_addons_id_fk" FOREIGN KEY ("addon_id") REFERENCES "public"."service_addons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_addon_vehicle_compatibilities" ADD CONSTRAINT "service_addon_vehicle_compatibilities_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_package_items" ADD CONSTRAINT "service_package_items_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_package_items" ADD CONSTRAINT "service_package_items_service_id_service_catalog_items_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_package_items" ADD CONSTRAINT "service_package_items_addon_id_service_addons_id_fk" FOREIGN KEY ("addon_id") REFERENCES "public"."service_addons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_package_price_history" ADD CONSTRAINT "service_package_price_history_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_package_assignments" ADD CONSTRAINT "partner_package_assignments_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_package_assignments" ADD CONSTRAINT "partner_package_assignments_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_package_assignments" ADD CONSTRAINT "partner_package_assignments_submitted_by_app_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_package_assignments" ADD CONSTRAINT "partner_package_assignments_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_package_assignments" ADD CONSTRAINT "site_package_assignments_partner_assignment_id_partner_package_assignments_id_fk" FOREIGN KEY ("partner_assignment_id") REFERENCES "public"."partner_package_assignments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_package_assignments" ADD CONSTRAINT "site_package_assignments_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_package_assignments" ADD CONSTRAINT "site_package_assignments_submitted_by_app_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_package_assignments" ADD CONSTRAINT "site_package_assignments_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "service_categories_parent_name_unique" ON "service_categories" USING btree ("parent_id","category_name");--> statement-breakpoint
CREATE INDEX "service_categories_status_order_idx" ON "service_categories" USING btree ("status","sort_order");--> statement-breakpoint
CREATE INDEX "service_master_details_category_idx" ON "service_master_details" USING btree ("category_id","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "service_addon_compatibilities_pair_unique" ON "service_addon_compatibilities" USING btree ("addon_id","service_id");--> statement-breakpoint
CREATE INDEX "service_addon_compatibilities_service_idx" ON "service_addon_compatibilities" USING btree ("service_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_addon_model_compatibilities_unique" ON "service_addon_model_compatibilities" USING btree ("addon_id","platform_model_code");--> statement-breakpoint
CREATE INDEX "service_addon_model_compatibilities_model_idx" ON "service_addon_model_compatibilities" USING btree ("platform_model_code");--> statement-breakpoint
CREATE UNIQUE INDEX "service_addon_vehicle_compatibilities_unique" ON "service_addon_vehicle_compatibilities" USING btree ("addon_id","vehicle_type_code");--> statement-breakpoint
CREATE INDEX "service_addon_vehicle_compatibilities_type_idx" ON "service_addon_vehicle_compatibilities" USING btree ("vehicle_type_code");--> statement-breakpoint
CREATE UNIQUE INDEX "service_package_items_code_unique" ON "service_package_items" USING btree ("package_id","item_code");--> statement-breakpoint
CREATE INDEX "service_package_items_service_idx" ON "service_package_items" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "service_package_items_addon_idx" ON "service_package_items" USING btree ("addon_id");--> statement-breakpoint
CREATE INDEX "service_package_price_history_lookup_idx" ON "service_package_price_history" USING btree ("package_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_package_assignments_effective_unique" ON "partner_package_assignments" USING btree ("partner_id","package_id","effective_from");--> statement-breakpoint
CREATE INDEX "partner_package_assignments_package_status_idx" ON "partner_package_assignments" USING btree ("package_id","status");--> statement-breakpoint
INSERT INTO "service_package_price_history" ("package_id", "price", "currency", "effective_from", "change_reason")
SELECT "id", "price", 'VND', "created_at"::date, 'Giá hiện tại tại thời điểm bật lịch sử giá'
FROM "service_packages"
WHERE NOT EXISTS (
  SELECT 1
  FROM "service_package_price_history"
  WHERE "service_package_price_history"."package_id" = "service_packages"."id"
);--> statement-breakpoint
CREATE INDEX "partner_package_assignments_partner_status_idx" ON "partner_package_assignments" USING btree ("partner_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "site_package_assignments_effective_unique" ON "site_package_assignments" USING btree ("partner_assignment_id","location_id","effective_from");--> statement-breakpoint
CREATE INDEX "site_package_assignments_location_status_idx" ON "site_package_assignments" USING btree ("location_id","status");