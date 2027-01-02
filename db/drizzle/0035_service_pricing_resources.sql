CREATE TABLE "service_price_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"vehicle_type_code" text,
	"partner_id" uuid,
	"min_price" numeric(12, 2) NOT NULL,
	"max_price" numeric(12, 2),
	"status" text DEFAULT 'active' NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_by" uuid,
	"retired_at" timestamp with time zone,
	CONSTRAINT "service_price_policies_range_check" CHECK ("service_price_policies"."min_price" >= 0 and ("service_price_policies"."max_price" is null or "service_price_policies"."max_price" >= "service_price_policies"."min_price")),
	CONSTRAINT "service_price_policies_status_check" CHECK ("service_price_policies"."status" in ('active', 'retired'))
);
--> statement-breakpoint
CREATE TABLE "station_service_bays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"bay_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wash_services" ADD COLUMN "sales_channels" text[] DEFAULT ARRAY['kiosk', 'counter', 'online']::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "location_service_assignments" ADD COLUMN "sales_channels" text[] DEFAULT ARRAY['kiosk', 'counter', 'online']::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "service_price_records" ADD COLUMN "vehicle_prices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "service_price_policies" ADD CONSTRAINT "service_price_policies_catalog_item_id_service_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_policies" ADD CONSTRAINT "service_price_policies_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_policies" ADD CONSTRAINT "service_price_policies_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_policies" ADD CONSTRAINT "service_price_policies_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_policies" ADD CONSTRAINT "service_price_policies_retired_by_app_users_id_fk" FOREIGN KEY ("retired_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_service_bays" ADD CONSTRAINT "station_service_bays_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_service_bays" ADD CONSTRAINT "station_service_bays_catalog_item_id_service_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_service_bays" ADD CONSTRAINT "station_service_bays_bay_id_location_bays_id_fk" FOREIGN KEY ("bay_id") REFERENCES "public"."location_bays"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_service_bays" ADD CONSTRAINT "station_service_bays_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "service_price_policies_active_unique" ON "service_price_policies" USING btree ("catalog_item_id",coalesce("vehicle_type_code", ''),coalesce("partner_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "service_price_policies"."status" = 'active';--> statement-breakpoint
CREATE INDEX "service_price_policies_partner_idx" ON "service_price_policies" USING btree ("partner_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "station_service_bays_unique" ON "station_service_bays" USING btree ("location_id","catalog_item_id","bay_id");--> statement-breakpoint
CREATE INDEX "station_service_bays_bay_idx" ON "station_service_bays" USING btree ("bay_id");--> statement-breakpoint
ALTER TABLE "location_service_assignments" ADD CONSTRAINT "location_service_assignments_channels_check" CHECK ("location_service_assignments"."sales_channels" <@ ARRAY['kiosk', 'counter', 'online']::text[]);