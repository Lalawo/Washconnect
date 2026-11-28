CREATE TABLE "franchise_fee_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"fee_type" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"service_value_base" numeric(15, 2) DEFAULT '0' NOT NULL,
	"royalty_rate_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"royalty_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"annual_fee_per_site" numeric(15, 2) DEFAULT '0' NOT NULL,
	"site_count" integer DEFAULT 0 NOT NULL,
	"fixed_fee_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"total_amount" numeric(15, 2) NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"payment_reference" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"paid_by" uuid,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_fee_charges_type_check" CHECK ("franchise_fee_charges"."fee_type" in ('royalty', 'annual_site_fee')),
	CONSTRAINT "franchise_fee_charges_status_check" CHECK ("franchise_fee_charges"."status" in ('draft', 'approved', 'paid', 'void')),
	CONSTRAINT "franchise_fee_charges_period_check" CHECK ("franchise_fee_charges"."period_end" >= "franchise_fee_charges"."period_start"),
	CONSTRAINT "franchise_fee_charges_amounts_check" CHECK (
      "franchise_fee_charges"."service_value_base" >= 0 and "franchise_fee_charges"."royalty_rate_percent" between 0 and 100 and
      "franchise_fee_charges"."royalty_amount" >= 0 and "franchise_fee_charges"."annual_fee_per_site" >= 0 and
      "franchise_fee_charges"."site_count" >= 0 and "franchise_fee_charges"."fixed_fee_amount" >= 0 and "franchise_fee_charges"."total_amount" >= 0
    )
);
--> statement-breakpoint
CREATE TABLE "franchise_fee_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"royalty_rate_percent" numeric(5, 2) NOT NULL,
	"royalty_period" text DEFAULT 'monthly' NOT NULL,
	"annual_fee_per_site" numeric(15, 2) NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_fee_schedules_partner_id_unique" UNIQUE("partner_id"),
	CONSTRAINT "franchise_fee_schedules_royalty_rate_check" CHECK ("franchise_fee_schedules"."royalty_rate_percent" between 0 and 100),
	CONSTRAINT "franchise_fee_schedules_annual_site_fee_check" CHECK ("franchise_fee_schedules"."annual_fee_per_site" >= 0),
	CONSTRAINT "franchise_fee_schedules_period_check" CHECK ("franchise_fee_schedules"."royalty_period" in ('monthly', 'quarterly', 'annual')),
	CONSTRAINT "franchise_fee_schedules_status_check" CHECK ("franchise_fee_schedules"."status" in ('active', 'suspended')),
	CONSTRAINT "franchise_fee_schedules_date_range_check" CHECK ("franchise_fee_schedules"."effective_to" is null or "franchise_fee_schedules"."effective_to" >= "franchise_fee_schedules"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "franchise_fee_charges" ADD CONSTRAINT "franchise_fee_charges_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_fee_charges" ADD CONSTRAINT "franchise_fee_charges_schedule_id_franchise_fee_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."franchise_fee_schedules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_fee_charges" ADD CONSTRAINT "franchise_fee_charges_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_fee_charges" ADD CONSTRAINT "franchise_fee_charges_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_fee_charges" ADD CONSTRAINT "franchise_fee_charges_paid_by_app_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_fee_schedules" ADD CONSTRAINT "franchise_fee_schedules_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_fee_schedules" ADD CONSTRAINT "franchise_fee_schedules_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_fee_schedules" ADD CONSTRAINT "franchise_fee_schedules_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "franchise_fee_charges_period_unique" ON "franchise_fee_charges" USING btree ("partner_id","fee_type","period_start","period_end");--> statement-breakpoint
CREATE INDEX "franchise_fee_charges_partner_status_period_idx" ON "franchise_fee_charges" USING btree ("partner_id","status","period_start");--> statement-breakpoint
CREATE INDEX "franchise_fee_schedules_status_effective_idx" ON "franchise_fee_schedules" USING btree ("status","effective_from","effective_to");