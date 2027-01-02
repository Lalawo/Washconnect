CREATE TABLE "vehicle_type_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type_code" text NOT NULL,
	"type_name" text NOT NULL,
	"vehicle_class" text NOT NULL,
	"wash_type_code" text NOT NULL,
	"body_style" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"seat_count_min" integer,
	"seat_count_max" integer,
	"length_mm" integer,
	"width_mm" integer,
	"height_mm" integer,
	"max_payload_kg" integer,
	"max_gross_weight_kg" integer,
	"supported_wash_models" text[] DEFAULT '{}' NOT NULL,
	"requires_manual_inspection" boolean DEFAULT false NOT NULL,
	"oversized" boolean DEFAULT false NOT NULL,
	"handling_notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"effective_from" date,
	"effective_to" date,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_type_profiles_type_code_unique" UNIQUE("type_code"),
	CONSTRAINT "vehicle_type_profiles_class_check" CHECK ("vehicle_type_profiles"."vehicle_class" in ('motorcycle', 'car', 'commercial')),
	CONSTRAINT "vehicle_type_profiles_body_style_check" CHECK ("vehicle_type_profiles"."body_style" in (
      'standard_motorcycle', 'scooter', 'sport_motorcycle', 'sedan', 'hatchback', 'coupe',
      'suv', 'mpv', 'pickup', 'van', 'light_truck', 'heavy_truck', 'bus', 'other'
    )),
	CONSTRAINT "vehicle_type_profiles_class_mapping_check" CHECK (
      ("vehicle_type_profiles"."vehicle_class" = 'motorcycle' and "vehicle_type_profiles"."wash_type_code" = 'MOTORCYCLE') or
      ("vehicle_type_profiles"."vehicle_class" in ('car', 'commercial') and "vehicle_type_profiles"."wash_type_code" = 'CAR')
    ),
	CONSTRAINT "vehicle_type_profiles_seat_check" CHECK (
      ("vehicle_type_profiles"."seat_count_min" is null or "vehicle_type_profiles"."seat_count_min" >= 1) and
      ("vehicle_type_profiles"."seat_count_max" is null or "vehicle_type_profiles"."seat_count_max" >= 1) and
      ("vehicle_type_profiles"."seat_count_min" is null or "vehicle_type_profiles"."seat_count_max" is null or "vehicle_type_profiles"."seat_count_max" >= "vehicle_type_profiles"."seat_count_min")
    ),
	CONSTRAINT "vehicle_type_profiles_dimensions_check" CHECK (
      ("vehicle_type_profiles"."length_mm" is null or "vehicle_type_profiles"."length_mm" > 0) and
      ("vehicle_type_profiles"."width_mm" is null or "vehicle_type_profiles"."width_mm" > 0) and
      ("vehicle_type_profiles"."height_mm" is null or "vehicle_type_profiles"."height_mm" > 0) and
      ("vehicle_type_profiles"."max_payload_kg" is null or "vehicle_type_profiles"."max_payload_kg" > 0) and
      ("vehicle_type_profiles"."max_gross_weight_kg" is null or "vehicle_type_profiles"."max_gross_weight_kg" > 0)
    ),
	CONSTRAINT "vehicle_type_profiles_wash_models_check" CHECK ("vehicle_type_profiles"."supported_wash_models" <@ ARRAY['SELF_WASH', 'AUTOMATIC_WASH']::text[]),
	CONSTRAINT "vehicle_type_profiles_status_check" CHECK ("vehicle_type_profiles"."status" in ('active', 'suspended')),
	CONSTRAINT "vehicle_type_profiles_effective_dates_check" CHECK (
      "vehicle_type_profiles"."effective_to" is null or "vehicle_type_profiles"."effective_from" is null or "vehicle_type_profiles"."effective_to" >= "vehicle_type_profiles"."effective_from"
    ),
	CONSTRAINT "vehicle_type_profiles_sort_order_check" CHECK ("vehicle_type_profiles"."sort_order" >= 0)
);
--> statement-breakpoint
ALTER TABLE "vehicle_type_profiles" ADD CONSTRAINT "vehicle_type_profiles_wash_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("wash_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vehicle_type_profiles_class_status_idx" ON "vehicle_type_profiles" USING btree ("vehicle_class","status","sort_order");