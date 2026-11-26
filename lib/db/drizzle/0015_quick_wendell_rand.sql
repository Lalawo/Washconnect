ALTER TABLE "locations" ADD COLUMN "development_type" text DEFAULT 'franchise' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "legal_entity_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "tax_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "business_registration_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "property_ownership" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "lease_expiry_date" date;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "land_area_sqm" integer;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "built_up_area_sqm" integer;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "planned_bay_count" integer;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "expected_daily_capacity" integer;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "planned_opening_date" date;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "brand_id" uuid;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "development_type" text DEFAULT 'franchise' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "legal_entity_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "tax_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "business_registration_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "property_ownership" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "lease_expiry_date" date;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "land_area_sqm" integer;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "built_up_area_sqm" integer;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "planned_bay_count" integer;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "expected_daily_capacity" integer;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_development_type_check" CHECK ("locations"."development_type" in ('company_owned', 'franchise', 'licensed', 'joint_venture'));--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_property_ownership_check" CHECK ("locations"."property_ownership" in ('owned', 'leased', 'subleased', 'other'));--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_coordinate_pair_check" CHECK (("locations"."latitude" is null and "locations"."longitude" is null) or ("locations"."latitude" between -90 and 90 and "locations"."longitude" between -180 and 180));--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_nonnegative_site_capacity_check" CHECK (("locations"."land_area_sqm" is null or "locations"."land_area_sqm" >= 0) and ("locations"."built_up_area_sqm" is null or "locations"."built_up_area_sqm" >= 0) and ("locations"."planned_bay_count" is null or "locations"."planned_bay_count" >= 0) and ("locations"."expected_daily_capacity" is null or "locations"."expected_daily_capacity" >= 0));--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_development_type_check" CHECK ("franchise_location_proposals"."development_type" in ('company_owned', 'franchise', 'licensed', 'joint_venture'));--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_property_ownership_check" CHECK ("franchise_location_proposals"."property_ownership" in ('owned', 'leased', 'subleased', 'other'));--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_coordinate_pair_check" CHECK (("franchise_location_proposals"."latitude" is null and "franchise_location_proposals"."longitude" is null) or ("franchise_location_proposals"."latitude" between -90 and 90 and "franchise_location_proposals"."longitude" between -180 and 180));--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_nonnegative_site_capacity_check" CHECK (("franchise_location_proposals"."land_area_sqm" is null or "franchise_location_proposals"."land_area_sqm" >= 0) and ("franchise_location_proposals"."built_up_area_sqm" is null or "franchise_location_proposals"."built_up_area_sqm" >= 0) and ("franchise_location_proposals"."planned_bay_count" is null or "franchise_location_proposals"."planned_bay_count" >= 0) and ("franchise_location_proposals"."expected_daily_capacity" is null or "franchise_location_proposals"."expected_daily_capacity" >= 0));