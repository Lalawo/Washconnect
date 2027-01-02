CREATE TABLE "promotion_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"promotion_id" uuid NOT NULL,
	"voucher_id" uuid,
	"order_id" integer NOT NULL,
	"customer_id" integer,
	"plate_key" text,
	"amount" numeric(12, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotion_redemptions_amount_check" CHECK ("promotion_redemptions"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "promotion_vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"promotion_id" uuid NOT NULL,
	"code" text NOT NULL,
	"max_redemptions" integer DEFAULT 1,
	"expires_at" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotion_vouchers_code_unique" UNIQUE("code"),
	CONSTRAINT "promotion_vouchers_status_check" CHECK ("promotion_vouchers"."status" in ('active', 'revoked')),
	CONSTRAINT "promotion_vouchers_limit_check" CHECK ("promotion_vouchers"."max_redemptions" is null or "promotion_vouchers"."max_redemptions" > 0)
);
--> statement-breakpoint
CREATE TABLE "promotions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"partner_id" uuid,
	"discount_type" text NOT NULL,
	"discount_value" numeric(12, 2) NOT NULL,
	"max_discount" numeric(12, 2),
	"min_order_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"service_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"vehicle_type_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"location_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sales_channels" jsonb DEFAULT '["counter","kiosk"]'::jsonb NOT NULL,
	"requires_voucher" boolean DEFAULT false NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"usage_limit" integer,
	"per_vehicle_limit" integer,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotions_code_unique" UNIQUE("code"),
	CONSTRAINT "promotions_discount_check" CHECK ("promotions"."discount_type" in ('percent', 'fixed') and "promotions"."discount_value" > 0 and ("promotions"."discount_type" = 'fixed' or "promotions"."discount_value" <= 100)),
	CONSTRAINT "promotions_limits_check" CHECK ("promotions"."min_order_amount" >= 0 and ("promotions"."max_discount" is null or "promotions"."max_discount" > 0) and ("promotions"."usage_limit" is null or "promotions"."usage_limit" > 0) and ("promotions"."per_vehicle_limit" is null or "promotions"."per_vehicle_limit" > 0)),
	CONSTRAINT "promotions_period_check" CHECK ("promotions"."ends_at" is null or "promotions"."ends_at" > "promotions"."starts_at"),
	CONSTRAINT "promotions_status_check" CHECK ("promotions"."status" in ('draft', 'active', 'paused', 'ended'))
);
--> statement-breakpoint
ALTER TABLE "wash_orders" ADD COLUMN "discount_amount" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "wash_orders" ADD COLUMN "discount" jsonb;--> statement-breakpoint
ALTER TABLE "wash_orders" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wash_orders" ADD COLUMN "cancelled_by" text;--> statement-breakpoint
ALTER TABLE "wash_orders" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_voucher_id_promotion_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."promotion_vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_order_id_wash_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."wash_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_vouchers" ADD CONSTRAINT "promotion_vouchers_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_vouchers" ADD CONSTRAINT "promotion_vouchers_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_redemptions_order_unique" ON "promotion_redemptions" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "promotion_redemptions_promotion_idx" ON "promotion_redemptions" USING btree ("promotion_id","plate_key");--> statement-breakpoint
CREATE INDEX "promotion_redemptions_voucher_idx" ON "promotion_redemptions" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "promotion_vouchers_promotion_idx" ON "promotion_vouchers" USING btree ("promotion_id","created_at");--> statement-breakpoint
CREATE INDEX "promotions_status_period_idx" ON "promotions" USING btree ("status","starts_at","ends_at");--> statement-breakpoint
CREATE INDEX "promotions_partner_idx" ON "promotions" USING btree ("partner_id");--> statement-breakpoint
CREATE INDEX "wash_orders_created_idx" ON "wash_orders" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "wash_orders" ADD CONSTRAINT "wash_orders_discount_check" CHECK ("wash_orders"."discount_amount" >= 0);