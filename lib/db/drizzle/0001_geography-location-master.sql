CREATE TABLE "countries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_code" text NOT NULL,
	"country_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "countries_country_code_unique" UNIQUE("country_code"),
	CONSTRAINT "countries_status_check" CHECK ("countries"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
INSERT INTO "countries" ("country_code", "country_name", "status")
VALUES ('VN', 'Việt Nam', 'active')
ON CONFLICT ("country_code") DO NOTHING;
--> statement-breakpoint
CREATE TABLE "districts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"province_id" uuid NOT NULL,
	"district_code" text NOT NULL,
	"district_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "districts_status_check" CHECK ("districts"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"district_id" uuid NOT NULL,
	"ward_code" text NOT NULL,
	"ward_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wards_status_check" CHECK ("wards"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "location_bays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"bay_code" text NOT NULL,
	"bay_name" text NOT NULL,
	"bay_type" text NOT NULL,
	"wash_model_id" uuid,
	"machine_id" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_bays_type_check" CHECK ("location_bays"."bay_type" in ('MANUAL_BAY', 'SELF_SERVICE_BAY', 'AUTOMATIC_BAY', 'WAITING_BAY', 'DETAILING_BAY')),
	CONSTRAINT "location_bays_status_check" CHECK ("location_bays"."status" in ('active', 'suspended', 'maintenance'))
);
--> statement-breakpoint
CREATE TABLE "location_lanes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"lane_code" text NOT NULL,
	"lane_name" text NOT NULL,
	"direction" text DEFAULT 'both' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_lanes_direction_check" CHECK ("location_lanes"."direction" in ('entry', 'exit', 'both')),
	CONSTRAINT "location_lanes_status_check" CHECK ("location_lanes"."status" in ('active', 'suspended', 'maintenance'))
);
--> statement-breakpoint
CREATE TABLE "location_operating_hours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"day_of_week" integer NOT NULL,
	"opens_at" time,
	"closes_at" time,
	"is_closed" boolean DEFAULT false NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_operating_hours_day_check" CHECK ("location_operating_hours"."day_of_week" between 0 and 6),
	CONSTRAINT "location_operating_hours_time_check" CHECK (("location_operating_hours"."is_closed" = true and "location_operating_hours"."opens_at" is null and "location_operating_hours"."closes_at" is null) or ("location_operating_hours"."is_closed" = false and "location_operating_hours"."opens_at" is not null and "location_operating_hours"."closes_at" is not null and "location_operating_hours"."opens_at" <> "location_operating_hours"."closes_at")),
	CONSTRAINT "location_operating_hours_effective_dates_check" CHECK ("location_operating_hours"."effective_to" is null or "location_operating_hours"."effective_to" >= "location_operating_hours"."effective_from"),
	CONSTRAINT "location_operating_hours_status_check" CHECK ("location_operating_hours"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "location_status_histories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"previous_status" text,
	"next_status" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"changed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_status_histories_status_check" CHECK ("location_status_histories"."next_status" in ('unassigned', 'active', 'suspended', 'maintenance'))
);
--> statement-breakpoint
INSERT INTO "location_status_histories" ("location_id", "previous_status", "next_status", "reason", "changed_by", "created_at")
SELECT "id", NULL, "status", 'Initial state before status history was enabled', NULL, "created_at"
FROM "locations";
--> statement-breakpoint
CREATE TABLE "location_wash_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"wash_model_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_wash_models_effective_dates_check" CHECK ("location_wash_models"."effective_to" is null or "location_wash_models"."effective_to" >= "location_wash_models"."effective_from"),
	CONSTRAINT "location_wash_models_status_check" CHECK ("location_wash_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "location_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"zone_code" text NOT NULL,
	"zone_name" text NOT NULL,
	"zone_type" text DEFAULT 'general' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_zones_status_check" CHECK ("location_zones"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "location_zones_id_location_unique" ON "location_zones" USING btree ("id","location_id");
--> statement-breakpoint
CREATE TABLE "wash_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model_code" text NOT NULL,
	"model_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_models_model_code_unique" UNIQUE("model_code"),
	CONSTRAINT "wash_models_status_check" CHECK ("wash_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "district_id" uuid;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "ward_id" uuid;--> statement-breakpoint
ALTER TABLE "provinces" ADD COLUMN "country_id" uuid;--> statement-breakpoint
UPDATE "provinces"
SET "country_id" = (SELECT "id" FROM "countries" WHERE "country_code" = 'VN')
WHERE "country_id" IS NULL;--> statement-breakpoint
ALTER TABLE "provinces" ALTER COLUMN "country_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "districts" ADD CONSTRAINT "districts_province_id_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wards" ADD CONSTRAINT "wards_district_id_districts_id_fk" FOREIGN KEY ("district_id") REFERENCES "public"."districts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_bays" ADD CONSTRAINT "location_bays_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_bays" ADD CONSTRAINT "location_bays_wash_model_id_wash_models_id_fk" FOREIGN KEY ("wash_model_id") REFERENCES "public"."wash_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_bays" ADD CONSTRAINT "location_bays_machine_id_devices_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_bays" ADD CONSTRAINT "location_bays_zone_location_fk" FOREIGN KEY ("zone_id","location_id") REFERENCES "public"."location_zones"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_lanes" ADD CONSTRAINT "location_lanes_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_operating_hours" ADD CONSTRAINT "location_operating_hours_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_status_histories" ADD CONSTRAINT "location_status_histories_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_status_histories" ADD CONSTRAINT "location_status_histories_changed_by_app_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD CONSTRAINT "location_wash_models_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD CONSTRAINT "location_wash_models_wash_model_id_wash_models_id_fk" FOREIGN KEY ("wash_model_id") REFERENCES "public"."wash_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_zones" ADD CONSTRAINT "location_zones_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "districts_province_code_unique" ON "districts" USING btree ("province_id","district_code");--> statement-breakpoint
CREATE INDEX "districts_province_status_idx" ON "districts" USING btree ("province_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wards_district_code_unique" ON "wards" USING btree ("district_id","ward_code");--> statement-breakpoint
CREATE INDEX "wards_district_status_idx" ON "wards" USING btree ("district_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "location_bays_location_code_unique" ON "location_bays" USING btree ("location_id","bay_code");--> statement-breakpoint
CREATE INDEX "location_bays_location_status_idx" ON "location_bays" USING btree ("location_id","status");--> statement-breakpoint
CREATE INDEX "location_bays_zone_idx" ON "location_bays" USING btree ("zone_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "location_lanes_location_code_unique" ON "location_lanes" USING btree ("location_id","lane_code");--> statement-breakpoint
CREATE INDEX "location_lanes_location_status_idx" ON "location_lanes" USING btree ("location_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "location_operating_hours_effective_unique" ON "location_operating_hours" USING btree ("location_id","day_of_week","effective_from");--> statement-breakpoint
CREATE INDEX "location_operating_hours_lookup_idx" ON "location_operating_hours" USING btree ("location_id","status","day_of_week");--> statement-breakpoint
CREATE INDEX "location_status_histories_location_created_idx" ON "location_status_histories" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "location_wash_models_effective_unique" ON "location_wash_models" USING btree ("location_id","wash_model_id","effective_from");--> statement-breakpoint
CREATE INDEX "location_wash_models_lookup_idx" ON "location_wash_models" USING btree ("location_id","status","enabled");--> statement-breakpoint
CREATE UNIQUE INDEX "location_zones_location_code_unique" ON "location_zones" USING btree ("location_id","zone_code");--> statement-breakpoint
CREATE INDEX "location_zones_location_status_idx" ON "location_zones" USING btree ("location_id","status");--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_district_id_districts_id_fk" FOREIGN KEY ("district_id") REFERENCES "public"."districts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provinces" ADD CONSTRAINT "provinces_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE restrict ON UPDATE no action;