CREATE TABLE "communication_protocols" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"transport" text DEFAULT 'ethernet' NOT NULL,
	CONSTRAINT "communication_protocols_code_check" CHECK ("communication_protocols"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "communication_protocols_status_check" CHECK ("communication_protocols"."status" in ('active', 'suspended')),
	CONSTRAINT "communication_protocols_transport_check" CHECK ("communication_protocols"."transport" in ('ethernet', 'serial'))
);
--> statement-breakpoint
CREATE TABLE "device_models" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"device_type_code" text NOT NULL,
	"manufacturer_code" text NOT NULL,
	"protocol_codes" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "device_models_code_check" CHECK ("device_models"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "device_models_status_check" CHECK ("device_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "device_types" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"category_code" text NOT NULL,
	CONSTRAINT "device_types_code_check" CHECK ("device_types"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "device_types_status_check" CHECK ("device_types"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "equipment_categories" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "equipment_categories_code_check" CHECK ("equipment_categories"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "equipment_categories_status_check" CHECK ("equipment_categories"."status" in ('active', 'suspended')),
	CONSTRAINT "equipment_categories_kind_check" CHECK ("equipment_categories"."kind" in ('device', 'machine'))
);
--> statement-breakpoint
CREATE TABLE "equipment_manufacturers" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "equipment_manufacturers_code_check" CHECK ("equipment_manufacturers"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "equipment_manufacturers_status_check" CHECK ("equipment_manufacturers"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "machine_models" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"machine_type_code" text NOT NULL,
	"manufacturer_code" text NOT NULL,
	"protocol_codes" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "machine_models_code_check" CHECK ("machine_models"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "machine_models_status_check" CHECK ("machine_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "machine_types" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"category_code" text NOT NULL,
	"wash_model_codes" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "machine_types_code_check" CHECK ("machine_types"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "machine_types_status_check" CHECK ("machine_types"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_brands" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_brands_code_check" CHECK ("vehicle_brands"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "vehicle_brands_status_check" CHECK ("vehicle_brands"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_classification_mappings" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"vehicle_type_code" text NOT NULL,
	"vehicle_class_code" text,
	CONSTRAINT "vehicle_classification_mappings_code_check" CHECK ("vehicle_classification_mappings"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "vehicle_classification_mappings_status_check" CHECK ("vehicle_classification_mappings"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_models" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"brand_code" text NOT NULL,
	"vehicle_class_code" text NOT NULL,
	CONSTRAINT "vehicle_models_code_check" CHECK ("vehicle_models"."code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "vehicle_models_status_check" CHECK ("vehicle_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "vehicle_types" DROP CONSTRAINT "vehicle_types_code_check";--> statement-breakpoint
ALTER TABLE "vehicle_type_profiles" DROP CONSTRAINT "vehicle_type_profiles_class_mapping_check";--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "device_model_code" text;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "operation_mode" text DEFAULT 'staffed' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "parent_model_code" text;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD COLUMN "is_selectable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "vehicle_types" ADD COLUMN "standard_code" text;--> statement-breakpoint
ALTER TABLE "vehicle_types" ADD COLUMN "category_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vehicle_types" ADD COLUMN "operational_class" text DEFAULT 'commercial' NOT NULL;--> statement-breakpoint
ALTER TABLE "vehicle_types" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "device_models" ADD CONSTRAINT "device_models_device_type_code_device_types_code_fk" FOREIGN KEY ("device_type_code") REFERENCES "public"."device_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_models" ADD CONSTRAINT "device_models_manufacturer_code_equipment_manufacturers_code_fk" FOREIGN KEY ("manufacturer_code") REFERENCES "public"."equipment_manufacturers"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_types" ADD CONSTRAINT "device_types_category_code_equipment_categories_code_fk" FOREIGN KEY ("category_code") REFERENCES "public"."equipment_categories"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_models" ADD CONSTRAINT "machine_models_machine_type_code_machine_types_code_fk" FOREIGN KEY ("machine_type_code") REFERENCES "public"."machine_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_models" ADD CONSTRAINT "machine_models_manufacturer_code_equipment_manufacturers_code_fk" FOREIGN KEY ("manufacturer_code") REFERENCES "public"."equipment_manufacturers"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_types" ADD CONSTRAINT "machine_types_category_code_equipment_categories_code_fk" FOREIGN KEY ("category_code") REFERENCES "public"."equipment_categories"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_classification_mappings" ADD CONSTRAINT "vehicle_classification_mappings_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_classification_mappings" ADD CONSTRAINT "vehicle_classification_mappings_vehicle_class_code_vehicle_type_profiles_type_code_fk" FOREIGN KEY ("vehicle_class_code") REFERENCES "public"."vehicle_type_profiles"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_models" ADD CONSTRAINT "vehicle_models_brand_code_vehicle_brands_code_fk" FOREIGN KEY ("brand_code") REFERENCES "public"."vehicle_brands"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_models" ADD CONSTRAINT "vehicle_models_vehicle_class_code_vehicle_type_profiles_type_code_fk" FOREIGN KEY ("vehicle_class_code") REFERENCES "public"."vehicle_type_profiles"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_models_type_idx" ON "device_models" USING btree ("device_type_code");--> statement-breakpoint
CREATE INDEX "device_types_category_idx" ON "device_types" USING btree ("category_code");--> statement-breakpoint
CREATE INDEX "machine_models_type_idx" ON "machine_models" USING btree ("machine_type_code");--> statement-breakpoint
CREATE INDEX "machine_types_category_idx" ON "machine_types" USING btree ("category_code");--> statement-breakpoint
CREATE INDEX "vehicle_models_brand_idx" ON "vehicle_models" USING btree ("brand_code");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_device_model_code_device_models_code_fk" FOREIGN KEY ("device_model_code") REFERENCES "public"."device_models"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_parent_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("parent_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_types" ADD CONSTRAINT "vehicle_types_standard_code_unique" UNIQUE("standard_code");--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_operation_mode_check" CHECK ("platform_wash_models"."operation_mode" in ('self_service', 'automatic', 'staffed'));--> statement-breakpoint
ALTER TABLE "platform_wash_models" ADD CONSTRAINT "platform_wash_models_parent_check" CHECK ("platform_wash_models"."parent_model_code" is null or "platform_wash_models"."parent_model_code" <> "platform_wash_models"."model_code");--> statement-breakpoint
ALTER TABLE "vehicle_types" ADD CONSTRAINT "vehicle_types_operational_class_check" CHECK ("vehicle_types"."operational_class" in ('motorcycle', 'car', 'commercial'));--> statement-breakpoint
ALTER TABLE "vehicle_types" ADD CONSTRAINT "vehicle_types_code_check" CHECK ("vehicle_types"."type_code" ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$');--> statement-breakpoint
-- Vehicle types: the two codes in use keep working and receive the standard codes; trucks and buses get their own type.
UPDATE "vehicle_types" SET "standard_code" = '2W', "category_name" = 'Xe hai bánh', "operational_class" = 'motorcycle', "sort_order" = 10 WHERE "type_code" = 'MOTORCYCLE';--> statement-breakpoint
UPDATE "vehicle_types" SET "standard_code" = '4W', "category_name" = 'Xe bốn bánh', "operational_class" = 'car', "sort_order" = 20 WHERE "type_code" = 'CAR';--> statement-breakpoint
INSERT INTO "vehicle_types" ("type_code", "standard_code", "category_name", "type_name", "description", "operational_class", "sort_order")
VALUES ('OTHER', 'OTHER', 'Khác', 'Xe khác', 'Xe tải, xe buýt và các loại xe khác.', 'commercial', 30)
ON CONFLICT ("type_code") DO NOTHING;--> statement-breakpoint
UPDATE "vehicle_type_profiles" SET "wash_type_code" = 'OTHER', "updated_at" = now()
WHERE "vehicle_class" = 'commercial' AND "body_style" IN ('light_truck', 'heavy_truck', 'bus') AND "wash_type_code" = 'CAR';--> statement-breakpoint
-- Starting vehicle classes, only for body styles that no profile covers yet.
INSERT INTO "vehicle_type_profiles" ("type_code", "type_name", "vehicle_class", "wash_type_code", "body_style", "sort_order")
SELECT seed.* FROM (VALUES
  ('MOTORCYCLE', 'Xe máy', 'motorcycle', 'MOTORCYCLE', 'standard_motorcycle', 10),
  ('SEDAN', 'Sedan', 'car', 'CAR', 'sedan', 20),
  ('SUV', 'SUV', 'car', 'CAR', 'suv', 30),
  ('MPV', 'MPV', 'car', 'CAR', 'mpv', 40),
  ('PICKUP', 'Bán tải', 'car', 'CAR', 'pickup', 50),
  ('TRUCK', 'Xe tải', 'commercial', 'OTHER', 'heavy_truck', 60),
  ('BUS', 'Xe buýt', 'commercial', 'OTHER', 'bus', 70)
) AS seed("type_code", "type_name", "vehicle_class", "wash_type_code", "body_style", "sort_order")
WHERE NOT EXISTS (SELECT 1 FROM "vehicle_type_profiles" AS existing WHERE existing."body_style" = seed."body_style")
ON CONFLICT ("type_code") DO NOTHING;--> statement-breakpoint
-- Operation mode of existing models, read from the same words the application used until now.
UPDATE "platform_wash_models" SET "operation_mode" = CASE
  WHEN concat_ws(' ', "model_code", "category", "operating_method") ~* 'SELF' THEN 'self_service'
  WHEN concat_ws(' ', "model_code", "category", "operating_method") ~* 'AUTOMATIC|TU DONG'
    OR concat_ws(' ', "category", "operating_method") ~ 'TỰ ĐỘNG|Tự động|Tự Động|tự động' THEN 'automatic'
  ELSE 'staffed' END;--> statement-breakpoint
-- The ten standard models start as drafts: an administrator reviews and approves each one before stations can use it.
INSERT INTO "platform_wash_models" ("model_code", "model_name", "description", "category", "operating_method", "operation_mode", "is_selectable", "status", "approval_status")
VALUES
  ('2W-SW', 'Xe máy tự rửa', 'Khách tự rửa xe máy tại khoang tự phục vụ.', 'Xe máy', 'Khách tự thao tác với thiết bị tại khoang.', 'self_service', true, 'draft', 'draft'),
  ('2W-AW', 'Xe máy rửa tự động', 'Máy rửa xe máy tự động.', 'Xe máy', 'Máy chạy theo chương trình sau khi xe vào đúng vị trí.', 'automatic', true, 'draft', 'draft'),
  ('2W-HAW', '2W-HAW (chờ định nghĩa)', 'Lộ trình nêu mã này nhưng chưa mô tả. Cần điền cách vận hành trước khi duyệt.', 'Xe máy', '', 'staffed', true, 'draft', 'draft'),
  ('4W-SW', 'Ô tô tự rửa', 'Khách tự rửa ô tô tại khoang tự phục vụ.', 'Ô tô', 'Khách tự thao tác với thiết bị tại khoang.', 'self_service', true, 'draft', 'draft'),
  ('4W-AW', 'Ô tô rửa tự động (nhóm)', 'Nhóm chung của rửa không chạm, giàn di động và băng chuyền. Trạm chọn một mô hình cụ thể trong nhóm.', 'Ô tô', 'Nhóm mô hình rửa tự động.', 'automatic', false, 'draft', 'draft'),
  ('4W-TW', 'Ô tô rửa không chạm', 'Máy phun áp lực, không dùng chổi.', 'Ô tô', 'Máy rửa không chạm chạy theo chương trình.', 'automatic', true, 'draft', 'draft'),
  ('4W-RW', 'Ô tô rửa giàn di động', 'Giàn máy di chuyển dọc theo xe đang đỗ.', 'Ô tô', 'Giàn rửa di chuyển quanh xe theo chương trình.', 'automatic', true, 'draft', 'draft'),
  ('4W-CW', 'Ô tô rửa băng chuyền', 'Xe đi qua các cụm rửa trên băng chuyền.', 'Ô tô', 'Băng chuyền kéo xe qua từng cụm rửa.', 'automatic', true, 'draft', 'draft'),
  ('4W-HW', 'Ô tô rửa tay', 'Nhân viên rửa xe bằng tay.', 'Ô tô', 'Nhân viên thực hiện từng bước rửa.', 'staffed', true, 'draft', 'draft'),
  ('4W-DW', 'Ô tô chăm sóc chi tiết', 'Nhân viên rửa và chăm sóc chi tiết.', 'Ô tô', 'Nhân viên thực hiện quy trình chăm sóc chi tiết.', 'staffed', true, 'draft', 'draft')
ON CONFLICT ("model_code") DO NOTHING;--> statement-breakpoint
UPDATE "platform_wash_models" SET "parent_model_code" = '4W-AW' WHERE "model_code" IN ('4W-TW', '4W-RW', '4W-CW') AND "approval_status" = 'draft';--> statement-breakpoint
INSERT INTO "wash_models" ("model_code", "platform_model_code", "model_name", "description", "status")
SELECT "model_code", "model_code", "model_name", "description", 'suspended' FROM "platform_wash_models"
WHERE "model_code" IN ('2W-SW', '2W-AW', '2W-HAW', '4W-SW', '4W-AW', '4W-TW', '4W-RW', '4W-CW', '4W-HW', '4W-DW')
ON CONFLICT ("model_code") DO NOTHING;--> statement-breakpoint
INSERT INTO "wash_model_vehicle_types" ("platform_model_code", "vehicle_type_code", "is_supported", "status")
SELECT "model_code", CASE WHEN "model_code" LIKE '2W-%' THEN 'MOTORCYCLE' ELSE 'CAR' END, true, 'active' FROM "platform_wash_models"
WHERE "model_code" IN ('2W-SW', '2W-AW', '2W-HAW', '4W-SW', '4W-AW', '4W-TW', '4W-RW', '4W-CW', '4W-HW', '4W-DW')
ON CONFLICT ("platform_model_code", "vehicle_type_code") DO NOTHING;--> statement-breakpoint
INSERT INTO "communication_protocols" ("code", "name", "transport", "description", "sort_order") VALUES
  ('HTTP_API', 'HTTP API', 'ethernet', 'API thiết bị của WashConnect.', 10),
  ('MQTT', 'MQTT', 'ethernet', '', 20),
  ('TCP_SOCKET', 'TCP Socket', 'ethernet', 'Dùng cho MCU Ethernet tự phát triển. Cần chốt giao thức lệnh trước khi kết nối thật.', 30),
  ('MODBUS_TCP', 'Modbus TCP', 'ethernet', '', 40),
  ('MODBUS_RTU', 'Modbus RTU', 'serial', '', 50),
  ('RTSP', 'RTSP', 'ethernet', 'Luồng hình của camera.', 60),
  ('ONVIF', 'ONVIF', 'ethernet', 'Chuẩn kết nối camera IP.', 70);--> statement-breakpoint
INSERT INTO "equipment_categories" ("code", "name", "kind", "sort_order") VALUES
  ('CAMERA', 'Camera', 'device', 10), ('CONTROLLER', 'Bộ điều khiển', 'device', 20), ('SENSOR', 'Cảm biến', 'device', 30),
  ('NETWORK', 'Mạng', 'device', 40), ('PAYMENT', 'Thanh toán', 'device', 50), ('DISPLAY', 'Hiển thị', 'device', 60),
  ('MOTORCYCLE_MACHINE', 'Máy rửa xe máy', 'machine', 110), ('CAR_MACHINE', 'Máy rửa ô tô', 'machine', 120);--> statement-breakpoint
INSERT INTO "device_types" ("code", "name", "category_code", "sort_order") VALUES
  ('ANPR_CAMERA', 'Camera biển số', 'CAMERA', 10), ('OVERVIEW_CAMERA', 'Camera quan sát', 'CAMERA', 20),
  ('MCU_PLC', 'MCU / PLC', 'CONTROLLER', 30), ('SAFETY_SENSOR', 'Cảm biến an toàn', 'SENSOR', 40),
  ('NETWORK_GATEWAY', 'Gateway trạm', 'NETWORK', 50), ('PAYMENT_TERMINAL', 'Máy thanh toán', 'PAYMENT', 60),
  ('KIOSK', 'Kiosk', 'DISPLAY', 70), ('DISPLAY_SCREEN', 'Màn hình', 'DISPLAY', 80);--> statement-breakpoint
INSERT INTO "machine_types" ("code", "name", "category_code", "wash_model_codes", "sort_order") VALUES
  ('MOTORCYCLE_AUTOMATIC', 'Máy rửa xe máy tự động', 'MOTORCYCLE_MACHINE', ARRAY['2W-AW'], 10),
  ('CAR_TOUCHLESS', 'Máy rửa ô tô không chạm', 'CAR_MACHINE', ARRAY['4W-TW'], 20),
  ('CAR_ROLLOVER', 'Máy rửa giàn di động', 'CAR_MACHINE', ARRAY['4W-RW'], 30),
  ('CAR_CONVEYOR', 'Máy rửa băng chuyền', 'CAR_MACHINE', ARRAY['4W-CW'], 40);--> statement-breakpoint
INSERT INTO "vehicle_classification_mappings" ("code", "name", "vehicle_type_code", "sort_order") VALUES
  ('MOTORCYCLE', 'motorcycle', 'MOTORCYCLE', 10), ('CAR', 'car', 'CAR', 20), ('TRUCK', 'truck', 'OTHER', 30), ('BUS', 'bus', 'OTHER', 40);
