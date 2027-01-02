CREATE TABLE "location_service_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_service_assignments_effective_dates_check" CHECK ("location_service_assignments"."effective_to" is null or "location_service_assignments"."effective_to" >= "location_service_assignments"."effective_from"),
	CONSTRAINT "location_service_assignments_status_check" CHECK ("location_service_assignments"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "service_catalog_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"item_type" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_catalog_items_code_unique" UNIQUE("code"),
	CONSTRAINT "service_catalog_items_type_check" CHECK ("service_catalog_items"."item_type" in ('service', 'amenity')),
	CONSTRAINT "service_catalog_items_status_check" CHECK ("service_catalog_items"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "location_service_assignments" ADD CONSTRAINT "location_service_assignments_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_service_assignments" ADD CONSTRAINT "location_service_assignments_catalog_item_id_service_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "location_service_assignments_effective_unique" ON "location_service_assignments" USING btree ("location_id","catalog_item_id","effective_from");--> statement-breakpoint
CREATE INDEX "location_service_assignments_lookup_idx" ON "location_service_assignments" USING btree ("location_id","status","enabled");