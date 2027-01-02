CREATE TABLE "franchise_location_proposal_wash_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposal_id" uuid NOT NULL,
	"platform_model_code" text NOT NULL,
	"wash_model_id" uuid NOT NULL,
	"approval_status" text DEFAULT 'submitted' NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"review_notes" text DEFAULT '' NOT NULL,
	"revision_number" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_location_proposal_wash_models_status_check" CHECK ("franchise_location_proposal_wash_models"."approval_status" in ('submitted', 'under_review', 'needs_revision', 'approved', 'rejected')),
	CONSTRAINT "franchise_location_proposal_wash_models_revision_check" CHECK ("franchise_location_proposal_wash_models"."revision_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "partner_wash_model_permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"platform_model_code" text NOT NULL,
	"permission_status" text DEFAULT 'active' NOT NULL,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_to" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"revoked_reason" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_wash_model_permissions_status_check" CHECK ("partner_wash_model_permissions"."permission_status" in ('active', 'inactive')),
	CONSTRAINT "partner_wash_model_permissions_validity_check" CHECK ("partner_wash_model_permissions"."valid_to" is null or "partner_wash_model_permissions"."valid_to" >= "partner_wash_model_permissions"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "site_bay_wash_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bay_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_bay_wash_model_effective_dates_check" CHECK ("site_bay_wash_models"."effective_to" is null or "site_bay_wash_models"."effective_to" >= "site_bay_wash_models"."effective_from"),
	CONSTRAINT "site_bay_wash_models_status_check" CHECK ("site_bay_wash_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "site_wash_model_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_wash_model_vehicle_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"vehicle_type_code" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_wash_model_vehicle_type_status_check" CHECK ("site_wash_model_vehicle_types"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wash_model_bay_requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_model_code" text NOT NULL,
	"bay_type" text NOT NULL,
	"minimum_count" integer DEFAULT 1 NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_model_bay_requirements_type_check" CHECK ("wash_model_bay_requirements"."bay_type" in ('MANUAL_BAY', 'SELF_SERVICE_BAY', 'AUTOMATIC_BAY', 'WAITING_BAY', 'DETAILING_BAY')),
	CONSTRAINT "wash_model_bay_requirements_count_check" CHECK ("wash_model_bay_requirements"."minimum_count" >= 0),
	CONSTRAINT "wash_model_bay_requirements_status_check" CHECK ("wash_model_bay_requirements"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wash_model_equipment_requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_model_code" text NOT NULL,
	"equipment_code" text NOT NULL,
	"equipment_name" text NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"minimum_quantity" integer DEFAULT 1 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_model_equipment_requirements_quantity_check" CHECK ("wash_model_equipment_requirements"."minimum_quantity" > 0),
	CONSTRAINT "wash_model_equipment_requirements_status_check" CHECK ("wash_model_equipment_requirements"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wash_model_pricing_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_model_code" text NOT NULL,
	"rule_code" text NOT NULL,
	"rule_name" text NOT NULL,
	"calculation_method" text NOT NULL,
	"vehicle_type_code" text,
	"service_id" uuid,
	"minimum_price" integer,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_model_pricing_rules_method_check" CHECK ("wash_model_pricing_rules"."calculation_method" in ('per_wash', 'per_minute', 'per_program', 'per_vehicle')),
	CONSTRAINT "wash_model_pricing_rules_minimum_check" CHECK ("wash_model_pricing_rules"."minimum_price" is null or "wash_model_pricing_rules"."minimum_price" >= 0),
	CONSTRAINT "wash_model_pricing_rules_status_check" CHECK ("wash_model_pricing_rules"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wash_model_qc_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_model_code" text NOT NULL,
	"check_code" text NOT NULL,
	"check_name" text NOT NULL,
	"stage" text NOT NULL,
	"sequence" integer NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"acceptance_criteria" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_model_qc_template_sequence_check" CHECK ("wash_model_qc_templates"."sequence" > 0),
	CONSTRAINT "wash_model_qc_template_status_check" CHECK ("wash_model_qc_templates"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wash_model_service_compatibilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_model_code" text NOT NULL,
	"service_id" uuid NOT NULL,
	"vehicle_type_code" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_model_service_compatibility_status_check" CHECK ("wash_model_service_compatibilities"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wash_model_vehicle_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_model_code" text NOT NULL,
	"vehicle_type_code" text NOT NULL,
	"is_supported" boolean DEFAULT true NOT NULL,
	"requirements" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_model_vehicle_types_status_check" CHECK ("wash_model_vehicle_types"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "wash_model_workflow_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_model_code" text NOT NULL,
	"step_code" text NOT NULL,
	"step_name" text NOT NULL,
	"sequence" integer NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"duration_minutes" integer,
	"instructions" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_model_workflow_template_sequence_check" CHECK ("wash_model_workflow_templates"."sequence" > 0),
	CONSTRAINT "wash_model_workflow_template_duration_check" CHECK ("wash_model_workflow_templates"."duration_minutes" is null or "wash_model_workflow_templates"."duration_minutes" > 0),
	CONSTRAINT "wash_model_workflow_template_status_check" CHECK ("wash_model_workflow_templates"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "platform_model_code" text;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "assignment_status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "activated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "revision_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "operating_method" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "pricing_method" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposal_wash_models" ADD CONSTRAINT "franchise_location_proposal_wash_models_proposal_id_franchise_location_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."franchise_location_proposals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposal_wash_models" ADD CONSTRAINT "franchise_location_proposal_wash_models_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposal_wash_models" ADD CONSTRAINT "franchise_location_proposal_wash_models_wash_model_id_wash_models_id_fk" FOREIGN KEY ("wash_model_id") REFERENCES "public"."wash_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposal_wash_models" ADD CONSTRAINT "franchise_location_proposal_wash_models_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_wash_model_permissions" ADD CONSTRAINT "partner_wash_model_permissions_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_wash_model_permissions" ADD CONSTRAINT "partner_wash_model_permissions_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_wash_model_permissions" ADD CONSTRAINT "partner_wash_model_permissions_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_wash_model_permissions" ADD CONSTRAINT "partner_wash_model_permissions_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_bay_wash_models" ADD CONSTRAINT "site_bay_wash_models_bay_id_location_bays_id_fk" FOREIGN KEY ("bay_id") REFERENCES "public"."location_bays"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_bay_wash_models" ADD CONSTRAINT "site_bay_wash_models_assignment_id_location_wash_models_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."location_wash_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wash_model_history" ADD CONSTRAINT "site_wash_model_history_assignment_id_location_wash_models_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."location_wash_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wash_model_history" ADD CONSTRAINT "site_wash_model_history_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wash_model_history" ADD CONSTRAINT "site_wash_model_history_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wash_model_vehicle_types" ADD CONSTRAINT "site_wash_model_vehicle_types_assignment_id_location_wash_models_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."location_wash_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wash_model_vehicle_types" ADD CONSTRAINT "site_wash_model_vehicle_types_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wash_model_vehicle_types" ADD CONSTRAINT "site_wash_model_vehicle_types_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_bay_requirements" ADD CONSTRAINT "wash_model_bay_requirements_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_equipment_requirements" ADD CONSTRAINT "wash_model_equipment_requirements_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_pricing_rules" ADD CONSTRAINT "wash_model_pricing_rules_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_pricing_rules" ADD CONSTRAINT "wash_model_pricing_rules_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_pricing_rules" ADD CONSTRAINT "wash_model_pricing_rules_service_id_service_catalog_items_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_qc_templates" ADD CONSTRAINT "wash_model_qc_templates_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_service_compatibilities" ADD CONSTRAINT "wash_model_service_compatibilities_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_service_compatibilities" ADD CONSTRAINT "wash_model_service_compatibilities_service_id_service_catalog_items_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_service_compatibilities" ADD CONSTRAINT "wash_model_service_compatibilities_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_vehicle_types" ADD CONSTRAINT "wash_model_vehicle_types_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_vehicle_types" ADD CONSTRAINT "wash_model_vehicle_types_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_model_workflow_templates" ADD CONSTRAINT "wash_model_workflow_templates_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "franchise_location_proposal_wash_models_unique" ON "franchise_location_proposal_wash_models" USING btree ("proposal_id","platform_model_code");--> statement-breakpoint
CREATE INDEX "franchise_location_proposal_wash_models_status_idx" ON "franchise_location_proposal_wash_models" USING btree ("platform_model_code","approval_status","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_wash_model_permissions_active_unique" ON "partner_wash_model_permissions" USING btree ("partner_id","platform_model_code") WHERE "partner_wash_model_permissions"."permission_status" = 'active';--> statement-breakpoint
CREATE INDEX "partner_wash_model_permissions_partner_idx" ON "partner_wash_model_permissions" USING btree ("partner_id","permission_status","valid_from");--> statement-breakpoint
CREATE UNIQUE INDEX "site_bay_wash_model_effective_unique" ON "site_bay_wash_models" USING btree ("bay_id","assignment_id","effective_from");--> statement-breakpoint
CREATE INDEX "site_bay_wash_models_assignment_idx" ON "site_bay_wash_models" USING btree ("assignment_id","status");--> statement-breakpoint
CREATE INDEX "site_wash_model_history_assignment_created_idx" ON "site_wash_model_history" USING btree ("assignment_id","created_at");--> statement-breakpoint
CREATE INDEX "site_wash_model_history_location_created_idx" ON "site_wash_model_history" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "site_wash_model_vehicle_type_unique" ON "site_wash_model_vehicle_types" USING btree ("assignment_id","vehicle_type_code");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_model_bay_requirements_model_type_unique" ON "wash_model_bay_requirements" USING btree ("platform_model_code","bay_type");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_model_equipment_requirements_model_code_unique" ON "wash_model_equipment_requirements" USING btree ("platform_model_code","equipment_code");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_model_pricing_rules_model_code_unique" ON "wash_model_pricing_rules" USING btree ("platform_model_code","rule_code");--> statement-breakpoint
CREATE INDEX "wash_model_pricing_rules_scope_idx" ON "wash_model_pricing_rules" USING btree ("platform_model_code","vehicle_type_code","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_model_qc_template_code_unique" ON "wash_model_qc_templates" USING btree ("platform_model_code","check_code");--> statement-breakpoint
CREATE INDEX "wash_model_qc_template_sequence_idx" ON "wash_model_qc_templates" USING btree ("platform_model_code","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_model_service_compatibility_unique" ON "wash_model_service_compatibilities" USING btree ("platform_model_code","service_id","vehicle_type_code");--> statement-breakpoint
CREATE INDEX "wash_model_service_compatibility_service_idx" ON "wash_model_service_compatibilities" USING btree ("service_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_model_vehicle_types_model_vehicle_unique" ON "wash_model_vehicle_types" USING btree ("platform_model_code","vehicle_type_code");--> statement-breakpoint
CREATE INDEX "wash_model_vehicle_types_vehicle_idx" ON "wash_model_vehicle_types" USING btree ("vehicle_type_code","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_model_workflow_template_code_unique" ON "wash_model_workflow_templates" USING btree ("platform_model_code","step_code");--> statement-breakpoint
CREATE INDEX "wash_model_workflow_template_sequence_idx" ON "wash_model_workflow_templates" USING btree ("platform_model_code","sequence");--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD CONSTRAINT "location_wash_models_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD CONSTRAINT "location_wash_models_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD CONSTRAINT "location_wash_models_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "location_wash_models_platform_effective_unique" ON "location_wash_models" USING btree ("location_id","platform_model_code","effective_from") WHERE "location_wash_models"."platform_model_code" is not null;--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD CONSTRAINT "location_wash_models_assignment_status_check" CHECK ("location_wash_models"."assignment_status" in ('draft', 'submitted', 'under_review', 'needs_revision', 'approved', 'active', 'suspended', 'rejected', 'retired'));--> statement-breakpoint
ALTER TABLE "location_wash_models" ADD CONSTRAINT "location_wash_models_revision_check" CHECK ("location_wash_models"."revision_number" > 0);
--> statement-breakpoint
UPDATE "wash_models"
SET "platform_model_code" = CASE
  WHEN "model_code" IN ('DEMO-WM-DETAILING', 'DEMO-WM-HAND', 'DEMO-WM-SELF') THEN 'SELF_WASH'
  WHEN "model_code" IN ('DEMO-WM-ROLLOVER', 'DEMO-WM-TOUCHLESS') THEN 'AUTOMATIC_WASH'
  ELSE "platform_model_code"
END
WHERE "model_code" IN (
  'DEMO-WM-DETAILING',
  'DEMO-WM-HAND',
  'DEMO-WM-SELF',
  'DEMO-WM-ROLLOVER',
  'DEMO-WM-TOUCHLESS'
);
--> statement-breakpoint
UPDATE "location_wash_models" AS assignment
SET "platform_model_code" = model."platform_model_code"
FROM "wash_models" AS model
WHERE assignment."wash_model_id" = model."id"
  AND assignment."platform_model_code" IS NULL
  AND model."platform_model_code" IS NOT NULL;
--> statement-breakpoint
UPDATE "platform_wash_models"
SET
  "description" = 'Khách hàng trực tiếp sử dụng khoang và thiết bị rửa tự phục vụ tại trạm.',
  "operating_method" = 'Khách check-in, chọn và thanh toán gói hoặc thời lượng. Nhân viên hướng dẫn an toàn, cấp khoang và thiết bị; khách tự thực hiện các bước rửa theo hướng dẫn. Kết thúc phiên, hệ thống ghi nhận thời lượng, thiết bị và trạng thái khoang.',
  "pricing_method" = 'Tính theo thời lượng sử dụng hoặc gói lượt; giá bán được cấu hình riêng theo dịch vụ, phương tiện và địa điểm.',
  "updated_at" = now()
WHERE "model_code" = 'SELF_WASH';
--> statement-breakpoint
UPDATE "platform_wash_models"
SET
  "description" = 'Xe được xử lý theo chu trình máy rửa tự động với kiểm tra an toàn và nghiệm thu trước bàn giao.',
  "operating_method" = 'Nhân viên check-in và xác nhận loại xe, kiểm tra điều kiện an toàn, hướng dẫn xe vào khoang và chọn chương trình. Bộ điều khiển chạy chu trình; nhân viên kiểm tra kết quả, xử lý ngoại lệ và bàn giao xe.',
  "pricing_method" = 'Tính theo phương tiện và chương trình rửa; giá bán được cấu hình riêng theo dịch vụ, phương tiện và địa điểm.',
  "updated_at" = now()
WHERE "model_code" = 'AUTOMATIC_WASH';
--> statement-breakpoint
INSERT INTO "wash_model_vehicle_types" ("platform_model_code", "vehicle_type_code", "is_supported", "status")
SELECT model."model_code", vehicle."type_code", true, 'active'
FROM "platform_wash_models" AS model
JOIN "vehicle_types" AS vehicle ON vehicle."status" = 'active'
WHERE (model."model_code" = 'SELF_WASH' AND vehicle."type_code" IN ('MOTORCYCLE', 'CAR'))
   OR (model."model_code" = 'AUTOMATIC_WASH' AND vehicle."type_code" = 'CAR')
ON CONFLICT ("platform_model_code", "vehicle_type_code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "wash_model_equipment_requirements" ("platform_model_code", "equipment_code", "equipment_name", "required", "minimum_quantity", "notes", "status")
VALUES
  ('SELF_WASH', 'PRESSURE_WASHER', 'Máy phun rửa áp lực', true, 1, 'Thiết bị chính cho mỗi khu tự rửa.', 'active'),
  ('SELF_WASH', 'FOAM_CANNON', 'Bình phun bọt tuyết', true, 1, 'Có thể bố trí theo khoang hoặc theo cụm khoang.', 'active'),
  ('SELF_WASH', 'VACUUM', 'Máy hút bụi', false, 1, 'Thiết bị bổ sung cho dịch vụ nội thất.', 'active'),
  ('AUTOMATIC_WASH', 'AUTOMATIC_WASH_MACHINE', 'Máy rửa xe tự động', true, 1, 'Cần khai báo model máy và lịch bảo trì tại site.', 'active'),
  ('AUTOMATIC_WASH', 'MACHINE_CONTROLLER', 'Bộ điều khiển máy', true, 1, 'Điều khiển chu trình và ghi nhận trạng thái máy.', 'active'),
  ('AUTOMATIC_WASH', 'SAFETY_SENSOR', 'Cảm biến an toàn', true, 1, 'Xác nhận xe ở đúng vị trí và chu trình có thể chạy.', 'active'),
  ('AUTOMATIC_WASH', 'DRYER', 'Cụm sấy', false, 1, 'Tùy cấu hình máy và chương trình rửa.', 'active')
ON CONFLICT ("platform_model_code", "equipment_code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "wash_model_bay_requirements" ("platform_model_code", "bay_type", "minimum_count", "required", "notes", "status")
VALUES
  ('SELF_WASH', 'SELF_SERVICE_BAY', 1, true, 'Tối thiểu một khoang tự phục vụ có thiết bị hoạt động.', 'active'),
  ('SELF_WASH', 'WAITING_BAY', 0, false, 'Có thể bố trí khu chờ riêng theo mặt bằng.', 'active'),
  ('AUTOMATIC_WASH', 'AUTOMATIC_BAY', 1, true, 'Tối thiểu một khoang tương thích với máy tự động.', 'active'),
  ('AUTOMATIC_WASH', 'WAITING_BAY', 0, false, 'Có thể bố trí khu chờ riêng theo mặt bằng.', 'active')
ON CONFLICT ("platform_model_code", "bay_type") DO NOTHING;
--> statement-breakpoint
INSERT INTO "wash_model_pricing_rules" ("platform_model_code", "rule_code", "rule_name", "calculation_method", "vehicle_type_code", "minimum_price", "notes", "status")
VALUES
  ('SELF_WASH', 'SELF_BY_DURATION', 'Theo thời lượng sử dụng', 'per_minute', NULL, NULL, 'Giá và bước thời lượng được cấu hình tại bảng giá theo site.', 'active'),
  ('SELF_WASH', 'SELF_BY_PROGRAM', 'Theo gói lượt tự rửa', 'per_program', NULL, NULL, 'Liên kết gói bán hàng hoặc chương trình tại cấp site.', 'active'),
  ('AUTOMATIC_WASH', 'AUTO_BY_PROGRAM', 'Theo chương trình máy', 'per_program', 'CAR', NULL, 'Mỗi chương trình máy có giá riêng theo site.', 'active')
ON CONFLICT ("platform_model_code", "rule_code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "wash_model_workflow_templates" ("platform_model_code", "step_code", "step_name", "sequence", "required", "duration_minutes", "instructions", "status")
VALUES
  ('SELF_WASH', 'CHECK_IN', 'Tiếp nhận và xác nhận phiên', 1, true, 5, 'Ghi nhận khách, phương tiện, gói hoặc thời lượng và trạng thái thanh toán.', 'active'),
  ('SELF_WASH', 'SAFETY_BRIEFING', 'Hướng dẫn an toàn', 2, true, 3, 'Hướng dẫn thiết bị, khu vực nguy hiểm và quy tắc sử dụng khoang.', 'active'),
  ('SELF_WASH', 'BAY_ASSIGNMENT', 'Gán khoang và thiết bị', 3, true, 2, 'Chọn khoang đang hoạt động, đúng loại phương tiện và đủ thiết bị.', 'active'),
  ('SELF_WASH', 'CUSTOMER_WASH', 'Khách tự thực hiện rửa xe', 4, true, NULL, 'Bắt đầu bộ đếm thời lượng; ghi nhận hỗ trợ hoặc sự cố nếu có.', 'active'),
  ('SELF_WASH', 'SESSION_CLOSE', 'Kết thúc và đóng phiên', 5, true, 2, 'Dừng bộ đếm, đối soát lượt/thời lượng và cập nhật khoang sẵn sàng.', 'active'),
  ('AUTOMATIC_WASH', 'CHECK_IN', 'Tiếp nhận và xác nhận phương tiện', 1, true, 5, 'Xác nhận biển số, loại xe, dịch vụ và thanh toán.', 'active'),
  ('AUTOMATIC_WASH', 'SAFETY_CHECK', 'Kiểm tra điều kiện an toàn', 2, true, 3, 'Kiểm tra kích thước, phụ kiện, cửa kính và điều kiện đưa xe vào máy.', 'active'),
  ('AUTOMATIC_WASH', 'POSITION_VEHICLE', 'Đưa xe vào đúng vị trí', 3, true, 3, 'Nhân viên xác nhận xe đúng tâm khoang và cảm biến sẵn sàng.', 'active'),
  ('AUTOMATIC_WASH', 'RUN_PROGRAM', 'Chạy chương trình máy', 4, true, NULL, 'Gửi lệnh chạy chương trình đã chọn và ghi nhận trạng thái bộ điều khiển.', 'active'),
  ('AUTOMATIC_WASH', 'QC_AND_HANDOVER', 'Kiểm tra chất lượng và bàn giao', 5, true, 5, 'Kiểm tra kết quả, xử lý chạy lại nếu cần và xác nhận bàn giao.', 'active')
ON CONFLICT ("platform_model_code", "step_code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "wash_model_qc_templates" ("platform_model_code", "check_code", "check_name", "stage", "sequence", "required", "acceptance_criteria", "status")
VALUES
  ('SELF_WASH', 'BAY_READY', 'Khoang và thiết bị sẵn sàng', 'before_service', 1, true, 'Thiết bị hoạt động, sàn an toàn, vật tư cơ bản sẵn có.', 'active'),
  ('SELF_WASH', 'SESSION_CLOSED', 'Phiên tự rửa đã đóng', 'after_service', 2, true, 'Thời lượng/lượt được ghi nhận; thiết bị và khoang chuyển về trạng thái phù hợp.', 'active'),
  ('SELF_WASH', 'INCIDENT_RECORDED', 'Sự cố được ghi nhận', 'exception', 3, false, 'Có mô tả và người tiếp nhận khi khách báo lỗi hoặc cần hỗ trợ.', 'active'),
  ('AUTOMATIC_WASH', 'VEHICLE_SAFE', 'Phương tiện đủ điều kiện chạy máy', 'before_service', 1, true, 'Xe đúng loại/kích thước; phụ kiện và điều kiện an toàn đã được xác nhận.', 'active'),
  ('AUTOMATIC_WASH', 'MACHINE_CYCLE_COMPLETE', 'Chu trình máy hoàn tất', 'during_service', 2, true, 'Bộ điều khiển báo hoàn tất, không có cảnh báo chưa xử lý.', 'active'),
  ('AUTOMATIC_WASH', 'FINAL_INSPECTION', 'Kiểm tra ngoại quan cuối', 'before_handover', 3, true, 'Nhân viên kiểm tra kết quả và ghi nhận chạy lại hoặc khiếu nại nếu có.', 'active')
ON CONFLICT ("platform_model_code", "check_code") DO NOTHING;