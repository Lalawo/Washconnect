CREATE TABLE "business_models" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"partner_type_code" text NOT NULL,
	"requires_contract" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_models_partner_type_code_unique" UNIQUE("partner_type_code"),
	CONSTRAINT "business_models_code_check" CHECK ("business_models"."code" ~ '^BM[0-9]{2}$'),
	CONSTRAINT "business_models_status_check" CHECK ("business_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "partner_service_authorizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"location_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"effective_from" date DEFAULT current_date NOT NULL,
	"effective_to" date,
	"note" text DEFAULT '' NOT NULL,
	"revoked_reason" text DEFAULT '' NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_service_authorizations_status_check" CHECK ("partner_service_authorizations"."status" in ('active', 'revoked')),
	CONSTRAINT "partner_service_authorizations_dates_check" CHECK ("partner_service_authorizations"."effective_to" is null or "partner_service_authorizations"."effective_to" >= "partner_service_authorizations"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "franchise_contracts" DROP CONSTRAINT "franchise_contracts_type_check";--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "business_model_code" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "tax_code" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "legal_representative" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "contact_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "contact_phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "contact_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "business_models" ADD CONSTRAINT "business_models_partner_type_code_partner_types_type_code_fk" FOREIGN KEY ("partner_type_code") REFERENCES "public"."partner_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_service_authorizations" ADD CONSTRAINT "partner_service_authorizations_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_service_authorizations" ADD CONSTRAINT "partner_service_authorizations_catalog_item_id_service_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_service_authorizations" ADD CONSTRAINT "partner_service_authorizations_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_service_authorizations" ADD CONSTRAINT "partner_service_authorizations_granted_by_app_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_service_authorizations_network_unique" ON "partner_service_authorizations" USING btree ("partner_id","catalog_item_id") WHERE "partner_service_authorizations"."status" = 'active' and "partner_service_authorizations"."location_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_service_authorizations_station_unique" ON "partner_service_authorizations" USING btree ("partner_id","catalog_item_id","location_id") WHERE "partner_service_authorizations"."status" = 'active' and "partner_service_authorizations"."location_id" is not null;--> statement-breakpoint
CREATE INDEX "partner_service_authorizations_partner_idx" ON "partner_service_authorizations" USING btree ("partner_id","status");--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_business_model_code_business_models_code_fk" FOREIGN KEY ("business_model_code") REFERENCES "public"."business_models"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_tax_code_unique" UNIQUE("tax_code");--> statement-breakpoint
ALTER TABLE "franchise_contracts" ADD CONSTRAINT "franchise_contracts_type_check" CHECK ("franchise_contracts"."contract_type" in ('franchise', 'partnership', 'renewal', 'amendment'));--> statement-breakpoint
INSERT INTO "business_models" ("code", "name", "description", "partner_type_code", "requires_contract", "sort_order") VALUES
	('BM01', 'Chuỗi tự đầu tư', 'WashConnect tự đầu tư và tự vận hành trạm.', 'COMPANY_OWNED', false, 1),
	('BM02', 'Đối tác hợp tác', 'Đối tác đầu tư hoặc vận hành trạm theo thỏa thuận hợp tác.', 'MANAGED_OPERATOR', true, 2),
	('BM03', 'Nhượng quyền', 'Bên nhận quyền đầu tư và vận hành trạm theo hợp đồng nhượng quyền.', 'FRANCHISE', true, 3)
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "organizations" SET "business_model_code" = "single"."code"
FROM (
	SELECT "partners"."organization_id", min("business_models"."code") AS "code"
	FROM "partners" LEFT JOIN "business_models" ON "business_models"."partner_type_code" = "partners"."partner_type_code"
	GROUP BY "partners"."organization_id"
	HAVING count(*) = count("business_models"."code") AND count(DISTINCT "business_models"."code") = 1
) AS "single"
WHERE "single"."organization_id" = "organizations"."id";--> statement-breakpoint
INSERT INTO "partner_service_authorizations" ("partner_id", "catalog_item_id", "note")
SELECT DISTINCT "locations"."partner_id", "location_service_assignments"."catalog_item_id", 'Dịch vụ trạm đã bán trước khi có quyền dịch vụ'
FROM "location_service_assignments"
INNER JOIN "locations" ON "locations"."id" = "location_service_assignments"."location_id"
INNER JOIN "service_catalog_items" ON "service_catalog_items"."id" = "location_service_assignments"."catalog_item_id"
WHERE "locations"."partner_id" IS NOT NULL AND "service_catalog_items"."item_type" = 'service'
	AND "location_service_assignments"."enabled" AND "location_service_assignments"."status" = 'active'
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "partner_wash_model_permissions" ("partner_id", "platform_model_code", "approved_at")
SELECT DISTINCT "locations"."partner_id", "wash_models"."platform_model_code", now()
FROM "location_wash_models"
INNER JOIN "locations" ON "locations"."id" = "location_wash_models"."location_id"
INNER JOIN "wash_models" ON "wash_models"."id" = "location_wash_models"."wash_model_id"
WHERE "locations"."partner_id" IS NOT NULL AND "wash_models"."platform_model_code" IS NOT NULL
	AND "location_wash_models"."enabled" AND "location_wash_models"."status" = 'active'
	AND NOT EXISTS (
		SELECT 1 FROM "partner_wash_model_permissions" AS "known"
		WHERE "known"."partner_id" = "locations"."partner_id" AND "known"."platform_model_code" = "wash_models"."platform_model_code"
	)
ON CONFLICT DO NOTHING;
