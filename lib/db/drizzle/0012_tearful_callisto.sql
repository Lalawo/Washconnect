CREATE TABLE "service_price_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"partner_id" uuid,
	"location_id" uuid,
	"price" numeric(12, 2) NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_reason" text,
	CONSTRAINT "service_price_records_scope_check" CHECK (
      ("service_price_records"."scope_type" = 'platform' and "service_price_records"."partner_id" is null and "service_price_records"."location_id" is null) or
      ("service_price_records"."scope_type" = 'partner' and "service_price_records"."partner_id" is not null and "service_price_records"."location_id" is null) or
      ("service_price_records"."scope_type" = 'location' and "service_price_records"."partner_id" is null and "service_price_records"."location_id" is not null)
    ),
	CONSTRAINT "service_price_records_status_check" CHECK ("service_price_records"."status" in ('pending', 'approved', 'rejected')),
	CONSTRAINT "service_price_records_price_check" CHECK ("service_price_records"."price" >= 0),
	CONSTRAINT "service_price_records_effective_dates_check" CHECK ("service_price_records"."effective_to" is null or "service_price_records"."effective_to" >= "service_price_records"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "service_price_records" ADD CONSTRAINT "service_price_records_catalog_item_id_service_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_records" ADD CONSTRAINT "service_price_records_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_records" ADD CONSTRAINT "service_price_records_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_records" ADD CONSTRAINT "service_price_records_requested_by_app_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_records" ADD CONSTRAINT "service_price_records_reviewed_by_app_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "service_price_records_platform_start_unique" ON "service_price_records" USING btree ("catalog_item_id","effective_from") WHERE "service_price_records"."scope_type" = 'platform';--> statement-breakpoint
CREATE UNIQUE INDEX "service_price_records_partner_start_unique" ON "service_price_records" USING btree ("partner_id","catalog_item_id","effective_from") WHERE "service_price_records"."scope_type" = 'partner';--> statement-breakpoint
CREATE UNIQUE INDEX "service_price_records_location_start_unique" ON "service_price_records" USING btree ("location_id","catalog_item_id","effective_from") WHERE "service_price_records"."scope_type" = 'location';--> statement-breakpoint
CREATE INDEX "service_price_records_scope_status_idx" ON "service_price_records" USING btree ("scope_type","partner_id","location_id","status","effective_from");--> statement-breakpoint
CREATE INDEX "service_price_records_catalog_status_idx" ON "service_price_records" USING btree ("catalog_item_id","status","effective_from");