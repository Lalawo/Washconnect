CREATE TABLE "location_payment_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"method_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"merchant_reference" text DEFAULT '' NOT NULL,
	"terminal_reference" text DEFAULT '' NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner_payment_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"method_id" uuid NOT NULL,
	"provider_id" uuid,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"method_code" text NOT NULL,
	"method_name" text NOT NULL,
	"category" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_methods_method_code_unique" UNIQUE("method_code"),
	CONSTRAINT "payment_methods_category_check" CHECK ("payment_methods"."category" in ('offline', 'bank', 'card', 'wallet', 'package', 'corporate')),
	CONSTRAINT "payment_methods_status_check" CHECK ("payment_methods"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "payment_provider_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_id" uuid NOT NULL,
	"method_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_code" text NOT NULL,
	"provider_name" text NOT NULL,
	"provider_type" text NOT NULL,
	"environment" text DEFAULT 'sandbox' NOT NULL,
	"endpoint_url" text DEFAULT '' NOT NULL,
	"credential_secret_ref" text,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_providers_provider_code_unique" UNIQUE("provider_code"),
	CONSTRAINT "payment_providers_environment_check" CHECK ("payment_providers"."environment" in ('sandbox', 'production', 'both')),
	CONSTRAINT "payment_providers_status_check" CHECK ("payment_providers"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "location_payment_methods" ADD CONSTRAINT "location_payment_methods_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_payment_methods" ADD CONSTRAINT "location_payment_methods_method_id_payment_methods_id_fk" FOREIGN KEY ("method_id") REFERENCES "public"."payment_methods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_payment_methods" ADD CONSTRAINT "location_payment_methods_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_payment_methods" ADD CONSTRAINT "partner_payment_methods_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_payment_methods" ADD CONSTRAINT "partner_payment_methods_method_id_payment_methods_id_fk" FOREIGN KEY ("method_id") REFERENCES "public"."payment_methods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_payment_methods" ADD CONSTRAINT "partner_payment_methods_provider_id_payment_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."payment_providers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_provider_methods" ADD CONSTRAINT "payment_provider_methods_provider_id_payment_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."payment_providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_provider_methods" ADD CONSTRAINT "payment_provider_methods_method_id_payment_methods_id_fk" FOREIGN KEY ("method_id") REFERENCES "public"."payment_methods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "location_payment_methods_pair_unique" ON "location_payment_methods" USING btree ("location_id","method_id");--> statement-breakpoint
CREATE INDEX "location_payment_methods_location_enabled_idx" ON "location_payment_methods" USING btree ("location_id","enabled");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_payment_methods_pair_unique" ON "partner_payment_methods" USING btree ("partner_id","method_id");--> statement-breakpoint
CREATE INDEX "partner_payment_methods_partner_enabled_idx" ON "partner_payment_methods" USING btree ("partner_id","enabled");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_provider_methods_pair_unique" ON "payment_provider_methods" USING btree ("provider_id","method_id");--> statement-breakpoint
CREATE INDEX "payment_provider_methods_method_idx" ON "payment_provider_methods" USING btree ("method_id");--> statement-breakpoint
CREATE INDEX "payment_providers_status_idx" ON "payment_providers" USING btree ("status");
--> statement-breakpoint
INSERT INTO "payment_methods" ("method_code", "method_name", "category", "description")
VALUES
	('cash', 'Tiền mặt', 'offline', 'Thu trực tiếp tại trạm.'),
	('qr', 'Chuyển khoản QR', 'bank', 'Ghi nhận thanh toán chuyển khoản hoặc mã QR.'),
	('bank_transfer', 'Chuyển khoản ngân hàng', 'bank', 'Ghi nhận giao dịch chuyển khoản ngân hàng.'),
	('card', 'Thẻ ngân hàng', 'card', 'Phương thức thanh toán bằng thẻ.'),
	('e_wallet', 'Ví điện tử', 'wallet', 'Thanh toán qua ví điện tử khi được cấp provider.'),
	('wallet', 'Ví WashConnect', 'wallet', 'Sử dụng số dư ví khách hàng hiện có.'),
	('package', 'Gói dịch vụ', 'package', 'Khấu trừ lượt trong gói dịch vụ đã mua.'),
	('corporate', 'Tài khoản doanh nghiệp', 'corporate', 'Ghi nhận thanh toán theo hợp đồng doanh nghiệp.')
ON CONFLICT ("method_code") DO NOTHING;