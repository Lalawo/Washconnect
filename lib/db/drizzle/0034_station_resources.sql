CREATE TABLE "device_connection_profiles" (
	"device_id" integer PRIMARY KEY NOT NULL,
	"protocol_code" text NOT NULL,
	"host" text DEFAULT '' NOT NULL,
	"port" integer,
	"path" text DEFAULT '' NOT NULL,
	"username" text DEFAULT '' NOT NULL,
	"secret_ciphertext" text,
	"capabilities" text[] DEFAULT '{}' NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_connection_profiles_port_check" CHECK ("device_connection_profiles"."port" is null or "device_connection_profiles"."port" between 1 and 65535)
);
--> statement-breakpoint
CREATE TABLE "device_connection_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" integer NOT NULL,
	"source" text NOT NULL,
	"passed" boolean NOT NULL,
	"simulated" boolean DEFAULT false NOT NULL,
	"safety_ok" boolean,
	"latency_ms" integer,
	"message" text DEFAULT '' NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"requested_by" uuid,
	"reported_by_device_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_connection_tests_source_check" CHECK ("device_connection_tests"."source" in ('server', 'gateway', 'simulator'))
);
--> statement-breakpoint
CREATE TABLE "device_requirement_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"device_id" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"paired_by" uuid,
	"paired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_by" uuid,
	"ended_at" timestamp with time zone,
	"end_reason" text DEFAULT '' NOT NULL,
	CONSTRAINT "device_requirement_assignments_status_check" CHECK ("device_requirement_assignments"."status" in ('active', 'ended'))
);
--> statement-breakpoint
CREATE TABLE "resource_device_requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_item_id" uuid NOT NULL,
	"requirement_key" text NOT NULL,
	"name" text NOT NULL,
	"device_type_code" text NOT NULL,
	"role" text DEFAULT 'general' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"adjustable" boolean DEFAULT false NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"safety_critical" boolean DEFAULT false NOT NULL,
	"protocol_codes" text[] DEFAULT '{}' NOT NULL,
	"device_model_codes" text[] DEFAULT '{}' NOT NULL,
	"capabilities" text[] DEFAULT '{}' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "resource_device_requirements_role_check" CHECK ("resource_device_requirements"."role" in ('general', 'gateway', 'anpr', 'overview', 'controller', 'safety', 'kiosk', 'payment', 'display')),
	CONSTRAINT "resource_device_requirements_quantity_check" CHECK ("resource_device_requirements"."quantity" between 0 and 50)
);
--> statement-breakpoint
CREATE TABLE "resource_profile_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"parent_key" text,
	"vehicle_type_code" text,
	"bay_type" text,
	"lane_direction" text,
	"machine_type_code" text,
	"quantity" integer DEFAULT 1 NOT NULL,
	"capacity" integer DEFAULT 1 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "resource_profile_items_kind_check" CHECK ("resource_profile_items"."kind" in ('station', 'lane', 'bay', 'machine')),
	CONSTRAINT "resource_profile_items_shape_check" CHECK (("resource_profile_items"."kind" <> 'bay' or "resource_profile_items"."bay_type" is not null) and ("resource_profile_items"."kind" <> 'machine' or "resource_profile_items"."parent_key" is not null)),
	CONSTRAINT "resource_profile_items_lane_check" CHECK ("resource_profile_items"."lane_direction" is null or "resource_profile_items"."lane_direction" in ('entry', 'exit', 'both')),
	CONSTRAINT "resource_profile_items_quantity_check" CHECK ("resource_profile_items"."quantity" between 1 and 20 and "resource_profile_items"."capacity" between 1 and 50)
);
--> statement-breakpoint
CREATE TABLE "resource_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"scope" text NOT NULL,
	"platform_model_code" text,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_profiles_code_check" CHECK ("resource_profiles"."code" ~ '^[A-Z0-9][A-Z0-9_-]{1,49}$'),
	CONSTRAINT "resource_profiles_scope_check" CHECK (("resource_profiles"."scope" = 'station' and "resource_profiles"."platform_model_code" is null) or ("resource_profiles"."scope" = 'wash_model' and "resource_profiles"."platform_model_code" is not null)),
	CONSTRAINT "resource_profiles_status_check" CHECK ("resource_profiles"."status" in ('draft', 'approved', 'retired')),
	CONSTRAINT "resource_profiles_version_check" CHECK ("resource_profiles"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "resource_validation_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"generation_id" uuid NOT NULL,
	"passed" boolean NOT NULL,
	"checks" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "station_resource_change_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"base_version" integer NOT NULL,
	"input" jsonb NOT NULL,
	"diff" jsonb NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"requested_by" uuid,
	"reviewed_by" uuid,
	"review_note" text DEFAULT '' NOT NULL,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "station_resource_change_requests_status_check" CHECK ("station_resource_change_requests"."status" in ('submitted', 'applied', 'rejected', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "station_resource_generations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"request_key" text NOT NULL,
	"input" jsonb NOT NULL,
	"profile_versions" jsonb NOT NULL,
	"change_request_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "station_resource_generations_request_key_unique" UNIQUE("request_key")
);
--> statement-breakpoint
CREATE TABLE "station_resource_generation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"generation_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"parent_id" uuid,
	"kind" text NOT NULL,
	"resource_code" text NOT NULL,
	"name" text NOT NULL,
	"platform_model_code" text,
	"vehicle_type_codes" text[] DEFAULT '{}' NOT NULL,
	"bay_type" text,
	"lane_direction" text,
	"capacity" integer DEFAULT 1 NOT NULL,
	"machine_type_code" text,
	"device_type_code" text,
	"role" text,
	"required" boolean DEFAULT true NOT NULL,
	"safety_critical" boolean DEFAULT false NOT NULL,
	"protocol_codes" text[] DEFAULT '{}' NOT NULL,
	"device_model_codes" text[] DEFAULT '{}' NOT NULL,
	"capabilities" text[] DEFAULT '{}' NOT NULL,
	"lane_id" uuid,
	"bay_id" uuid,
	"machine_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"removed_in_generation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "station_resource_generation_items_kind_check" CHECK ("station_resource_generation_items"."kind" in ('lane', 'bay', 'machine', 'device')),
	CONSTRAINT "station_resource_generation_items_device_check" CHECK ("station_resource_generation_items"."kind" <> 'device' or "station_resource_generation_items"."device_type_code" is not null),
	CONSTRAINT "station_resource_generation_items_status_check" CHECK ("station_resource_generation_items"."status" in ('active', 'removed'))
);
--> statement-breakpoint
CREATE TABLE "wash_machines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"machine_code" text NOT NULL,
	"machine_name" text NOT NULL,
	"machine_type_code" text,
	"machine_model_code" text,
	"serial_number" text,
	"bay_id" uuid,
	"controller_device_id" integer,
	"status" text DEFAULT 'pending_installation' NOT NULL,
	"installed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_machines_status_check" CHECK ("wash_machines"."status" in ('pending_installation', 'ready', 'maintenance', 'retired'))
);
--> statement-breakpoint
ALTER TABLE "locations" DROP CONSTRAINT "locations_status_check";--> statement-breakpoint
ALTER TABLE "location_status_histories" DROP CONSTRAINT "location_status_histories_status_check";--> statement-breakpoint
ALTER TABLE "site_development_tasks" DROP CONSTRAINT "site_development_tasks_type_check";--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "device_type_code" text;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "operating_model" text;--> statement-breakpoint
ALTER TABLE "device_connection_profiles" ADD CONSTRAINT "device_connection_profiles_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_connection_profiles" ADD CONSTRAINT "device_connection_profiles_protocol_code_communication_protocols_code_fk" FOREIGN KEY ("protocol_code") REFERENCES "public"."communication_protocols"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_connection_profiles" ADD CONSTRAINT "device_connection_profiles_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_connection_tests" ADD CONSTRAINT "device_connection_tests_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_connection_tests" ADD CONSTRAINT "device_connection_tests_requested_by_app_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_connection_tests" ADD CONSTRAINT "device_connection_tests_reported_by_device_id_devices_id_fk" FOREIGN KEY ("reported_by_device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_requirement_assignments" ADD CONSTRAINT "device_requirement_assignments_item_id_station_resource_generation_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."station_resource_generation_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_requirement_assignments" ADD CONSTRAINT "device_requirement_assignments_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_requirement_assignments" ADD CONSTRAINT "device_requirement_assignments_paired_by_app_users_id_fk" FOREIGN KEY ("paired_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_requirement_assignments" ADD CONSTRAINT "device_requirement_assignments_ended_by_app_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_device_requirements" ADD CONSTRAINT "resource_device_requirements_profile_item_id_resource_profile_items_id_fk" FOREIGN KEY ("profile_item_id") REFERENCES "public"."resource_profile_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_device_requirements" ADD CONSTRAINT "resource_device_requirements_device_type_code_device_types_code_fk" FOREIGN KEY ("device_type_code") REFERENCES "public"."device_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_profile_items" ADD CONSTRAINT "resource_profile_items_profile_id_resource_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."resource_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_profile_items" ADD CONSTRAINT "resource_profile_items_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_profile_items" ADD CONSTRAINT "resource_profile_items_machine_type_code_machine_types_code_fk" FOREIGN KEY ("machine_type_code") REFERENCES "public"."machine_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_profiles" ADD CONSTRAINT "resource_profiles_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_profiles" ADD CONSTRAINT "resource_profiles_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_profiles" ADD CONSTRAINT "resource_profiles_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_validation_records" ADD CONSTRAINT "resource_validation_records_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_validation_records" ADD CONSTRAINT "resource_validation_records_generation_id_station_resource_generations_id_fk" FOREIGN KEY ("generation_id") REFERENCES "public"."station_resource_generations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_validation_records" ADD CONSTRAINT "resource_validation_records_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_change_requests" ADD CONSTRAINT "station_resource_change_requests_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_change_requests" ADD CONSTRAINT "station_resource_change_requests_requested_by_app_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_change_requests" ADD CONSTRAINT "station_resource_change_requests_reviewed_by_app_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generations" ADD CONSTRAINT "station_resource_generations_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generations" ADD CONSTRAINT "station_resource_generations_change_request_id_station_resource_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."station_resource_change_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generations" ADD CONSTRAINT "station_resource_generations_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_generation_id_station_resource_generations_id_fk" FOREIGN KEY ("generation_id") REFERENCES "public"."station_resource_generations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_machine_type_code_machine_types_code_fk" FOREIGN KEY ("machine_type_code") REFERENCES "public"."machine_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_device_type_code_device_types_code_fk" FOREIGN KEY ("device_type_code") REFERENCES "public"."device_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_lane_id_location_lanes_id_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."location_lanes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_bay_id_location_bays_id_fk" FOREIGN KEY ("bay_id") REFERENCES "public"."location_bays"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_machine_id_wash_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."wash_machines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_removed_in_generation_id_station_resource_generations_id_fk" FOREIGN KEY ("removed_in_generation_id") REFERENCES "public"."station_resource_generations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_resource_generation_items" ADD CONSTRAINT "station_resource_generation_items_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."station_resource_generation_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_machines" ADD CONSTRAINT "wash_machines_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_machines" ADD CONSTRAINT "wash_machines_machine_type_code_machine_types_code_fk" FOREIGN KEY ("machine_type_code") REFERENCES "public"."machine_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_machines" ADD CONSTRAINT "wash_machines_machine_model_code_machine_models_code_fk" FOREIGN KEY ("machine_model_code") REFERENCES "public"."machine_models"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_machines" ADD CONSTRAINT "wash_machines_bay_id_location_bays_id_fk" FOREIGN KEY ("bay_id") REFERENCES "public"."location_bays"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_machines" ADD CONSTRAINT "wash_machines_controller_device_id_devices_id_fk" FOREIGN KEY ("controller_device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_connection_tests_device_idx" ON "device_connection_tests" USING btree ("device_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "device_requirement_assignments_item_unique" ON "device_requirement_assignments" USING btree ("item_id") WHERE "device_requirement_assignments"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "device_requirement_assignments_device_unique" ON "device_requirement_assignments" USING btree ("device_id") WHERE "device_requirement_assignments"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "resource_device_requirements_key_unique" ON "resource_device_requirements" USING btree ("profile_item_id","requirement_key");--> statement-breakpoint
CREATE UNIQUE INDEX "resource_profile_items_key_unique" ON "resource_profile_items" USING btree ("profile_id","item_key");--> statement-breakpoint
CREATE UNIQUE INDEX "resource_profiles_code_version_unique" ON "resource_profiles" USING btree ("code","version");--> statement-breakpoint
CREATE UNIQUE INDEX "resource_profiles_model_approved_unique" ON "resource_profiles" USING btree ("platform_model_code") WHERE "resource_profiles"."status" = 'approved' and "resource_profiles"."scope" = 'wash_model';--> statement-breakpoint
CREATE UNIQUE INDEX "resource_profiles_station_approved_unique" ON "resource_profiles" USING btree ("scope") WHERE "resource_profiles"."status" = 'approved' and "resource_profiles"."scope" = 'station';--> statement-breakpoint
CREATE INDEX "resource_validation_records_location_idx" ON "resource_validation_records" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "station_resource_change_requests_open_unique" ON "station_resource_change_requests" USING btree ("location_id") WHERE "station_resource_change_requests"."status" = 'submitted';--> statement-breakpoint
CREATE INDEX "station_resource_change_requests_status_idx" ON "station_resource_change_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "station_resource_generations_version_unique" ON "station_resource_generations" USING btree ("location_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "station_resource_generation_items_key_unique" ON "station_resource_generation_items" USING btree ("location_id","item_key") WHERE "station_resource_generation_items"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "station_resource_generation_items_code_unique" ON "station_resource_generation_items" USING btree ("location_id","resource_code");--> statement-breakpoint
CREATE INDEX "station_resource_generation_items_parent_idx" ON "station_resource_generation_items" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_machines_location_code_unique" ON "wash_machines" USING btree ("location_id","machine_code");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_machines_serial_unique" ON "wash_machines" USING btree ("serial_number") WHERE "wash_machines"."serial_number" is not null;--> statement-breakpoint
CREATE INDEX "wash_machines_bay_idx" ON "wash_machines" USING btree ("bay_id");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_device_type_code_device_types_code_fk" FOREIGN KEY ("device_type_code") REFERENCES "public"."device_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_operating_model_check" CHECK ("locations"."operating_model" is null or "locations"."operating_model" in ('self_service', 'automatic', 'hybrid', 'staffed'));--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_status_check" CHECK ("locations"."status" in ('unassigned', 'setup', 'ready', 'active', 'suspended', 'maintenance', 'closed'));--> statement-breakpoint
ALTER TABLE "location_status_histories" ADD CONSTRAINT "location_status_histories_status_check" CHECK ("location_status_histories"."next_status" in ('unassigned', 'setup', 'ready', 'active', 'suspended', 'maintenance', 'closed'));--> statement-breakpoint
ALTER TABLE "site_development_tasks" ADD CONSTRAINT "site_development_tasks_type_check" CHECK ("site_development_tasks"."task_type" in ('development', 'launch_checklist', 'installation'));--> statement-breakpoint
INSERT INTO "resource_profiles" ("code","name","scope","platform_model_code","description","status","approved_at") VALUES
	('STATION-STD', 'Hạ tầng trạm tiêu chuẩn', 'station', NULL, 'Làn vào, làn ra, camera, gateway và kiosk dùng chung cho cả trạm.', 'approved', now()),
	('RP-2W-SW', 'Khoang tự rửa xe máy', 'wash_model', '2W-SW', '', 'approved', now()),
	('RP-2W-AW', 'Khoang rửa xe máy tự động', 'wash_model', '2W-AW', '', 'approved', now()),
	('RP-4W-SW', 'Khoang tự rửa ô tô', 'wash_model', '4W-SW', '', 'approved', now()),
	('RP-4W-TW', 'Khoang rửa ô tô không chạm', 'wash_model', '4W-TW', '', 'approved', now()),
	('RP-4W-RW', 'Khoang rửa giàn di động', 'wash_model', '4W-RW', '', 'approved', now()),
	('RP-4W-CW', 'Đường rửa băng chuyền', 'wash_model', '4W-CW', '', 'approved', now()),
	('RP-2W-HAW', 'Khoang rửa xe máy có nhân viên', 'wash_model', '2W-HAW', 'Lộ trình chưa nêu cấu hình cho mô hình này. Kiểm tra và sửa trước khi duyệt.', 'draft', NULL),
	('RP-4W-HW', 'Khoang rửa tay ô tô', 'wash_model', '4W-HW', 'Lộ trình chưa nêu cấu hình cho mô hình này. Kiểm tra và sửa trước khi duyệt.', 'draft', NULL),
	('RP-4W-DW', 'Khoang chăm sóc chi tiết', 'wash_model', '4W-DW', 'Lộ trình chưa nêu cấu hình cho mô hình này. Kiểm tra và sửa trước khi duyệt.', 'draft', NULL),
	('RP-SELF_WASH', 'Khoang tự rửa', 'wash_model', 'SELF_WASH', 'Lập từ yêu cầu khoang và thiết bị sẵn có của mô hình.', 'approved', now()),
	('RP-AUTOMATIC_WASH', 'Khoang rửa tự động', 'wash_model', 'AUTOMATIC_WASH', 'Lập từ yêu cầu khoang và thiết bị sẵn có của mô hình.', 'approved', now());--> statement-breakpoint
INSERT INTO "resource_profile_items" ("profile_id","item_key","kind","name","parent_key","vehicle_type_code","bay_type","lane_direction","machine_type_code","quantity","capacity","sort_order")
SELECT "p"."id", "v"."item_key", "v"."kind", "v"."name", "v"."parent_key", "v"."vehicle", "v"."bay", "v"."lane", "v"."machine", "v"."quantity", "v"."capacity", "v"."sort"
FROM (VALUES
	('STATION-STD', 'LANE-IN', 'lane', 'Làn vào', NULL::text, NULL::text, NULL::text, 'entry'::text, NULL::text, 1, 1, 1),
	('STATION-STD', 'LANE-OUT', 'lane', 'Làn ra', NULL, NULL, NULL, 'exit', NULL, 1, 1, 2),
	('STATION-STD', 'SITE', 'station', 'Toàn trạm', NULL, NULL, NULL, NULL, NULL, 1, 1, 3),
	('RP-2W-SW', 'BAY', 'bay', 'Khoang tự rửa xe máy', NULL, 'MOTORCYCLE', 'SELF_SERVICE_BAY', NULL, NULL, 1, 1, 1),
	('RP-2W-AW', 'BAY', 'bay', 'Khoang rửa xe máy tự động', NULL, 'MOTORCYCLE', 'AUTOMATIC_BAY', NULL, NULL, 1, 1, 1),
	('RP-2W-AW', 'MACHINE', 'machine', 'Máy rửa', 'BAY', 'MOTORCYCLE', NULL, NULL, 'MOTORCYCLE_AUTOMATIC', 1, 1, 2),
	('RP-4W-SW', 'BAY', 'bay', 'Khoang tự rửa ô tô', NULL, 'CAR', 'SELF_SERVICE_BAY', NULL, NULL, 1, 1, 1),
	('RP-4W-TW', 'BAY', 'bay', 'Khoang rửa không chạm', NULL, 'CAR', 'AUTOMATIC_BAY', NULL, NULL, 1, 1, 1),
	('RP-4W-TW', 'MACHINE', 'machine', 'Máy rửa', 'BAY', 'CAR', NULL, NULL, 'CAR_TOUCHLESS', 1, 1, 2),
	('RP-4W-RW', 'BAY', 'bay', 'Khoang rửa giàn di động', NULL, 'CAR', 'AUTOMATIC_BAY', NULL, NULL, 1, 1, 1),
	('RP-4W-RW', 'MACHINE', 'machine', 'Máy rửa', 'BAY', 'CAR', NULL, NULL, 'CAR_ROLLOVER', 1, 1, 2),
	('RP-4W-CW', 'BAY', 'bay', 'Đường rửa băng chuyền', NULL, 'CAR', 'AUTOMATIC_BAY', NULL, NULL, 1, 1, 1),
	('RP-4W-CW', 'MACHINE', 'machine', 'Máy rửa', 'BAY', 'CAR', NULL, NULL, 'CAR_CONVEYOR', 1, 1, 2),
	('RP-2W-HAW', 'BAY', 'bay', 'Khoang rửa xe máy có nhân viên', NULL, 'MOTORCYCLE', 'MANUAL_BAY', NULL, NULL, 1, 1, 1),
	('RP-4W-HW', 'BAY', 'bay', 'Khoang rửa tay', NULL, 'CAR', 'MANUAL_BAY', NULL, NULL, 1, 1, 1),
	('RP-4W-DW', 'BAY', 'bay', 'Khoang chăm sóc chi tiết', NULL, 'CAR', 'DETAILING_BAY', NULL, NULL, 1, 1, 1),
	('RP-SELF_WASH', 'BAY', 'bay', 'Khoang tự rửa', NULL, NULL, 'SELF_SERVICE_BAY', NULL, NULL, 1, 1, 1),
	('RP-AUTOMATIC_WASH', 'BAY', 'bay', 'Khoang rửa tự động', NULL, NULL, 'AUTOMATIC_BAY', NULL, NULL, 1, 1, 1),
	('RP-AUTOMATIC_WASH', 'MACHINE', 'machine', 'Máy rửa', 'BAY', NULL, NULL, NULL, NULL, 1, 1, 2)
) AS "v" ("code","item_key","kind","name","parent_key","vehicle","bay","lane","machine","quantity","capacity","sort")
INNER JOIN "resource_profiles" AS "p" ON "p"."code" = "v"."code" AND "p"."version" = 1;--> statement-breakpoint
INSERT INTO "resource_device_requirements" ("profile_item_id","requirement_key","name","device_type_code","role","quantity","adjustable","required","safety_critical","sort_order")
SELECT "i"."id", "v"."key", "v"."name", "v"."device", "v"."role", "v"."quantity", "v"."adjustable", "v"."required", "v"."safety", "v"."sort"
FROM (VALUES
	('STATION-STD', 'LANE-IN', 'ANPR-IN', 'Camera biển số làn vào', 'ANPR_CAMERA', 'anpr', 1, false, true, false, 1),
	('STATION-STD', 'LANE-OUT', 'ANPR-OUT', 'Camera biển số làn ra', 'ANPR_CAMERA', 'anpr', 1, false, true, false, 2),
	('STATION-STD', 'SITE', 'GATEWAY', 'Gateway trạm', 'NETWORK_GATEWAY', 'gateway', 1, false, true, false, 3),
	('STATION-STD', 'SITE', 'KIOSK', 'Kiosk', 'KIOSK', 'kiosk', 1, true, true, false, 4),
	('STATION-STD', 'SITE', 'OVERVIEW', 'Camera quan sát', 'OVERVIEW_CAMERA', 'overview', 1, true, false, false, 5),
	('RP-2W-SW', 'BAY', 'CONTROLLER', 'Bộ điều khiển khoang', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-2W-AW', 'MACHINE', 'CONTROLLER', 'Bộ điều khiển máy', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-2W-AW', 'MACHINE', 'SAFETY', 'Cảm biến an toàn', 'SAFETY_SENSOR', 'safety', 1, false, true, true, 2),
	('RP-4W-SW', 'BAY', 'CONTROLLER', 'Bộ điều khiển khoang', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-4W-TW', 'MACHINE', 'CONTROLLER', 'Bộ điều khiển máy', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-4W-TW', 'MACHINE', 'SAFETY', 'Cảm biến an toàn', 'SAFETY_SENSOR', 'safety', 1, false, true, true, 2),
	('RP-4W-RW', 'MACHINE', 'CONTROLLER', 'Bộ điều khiển máy', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-4W-RW', 'MACHINE', 'SAFETY', 'Cảm biến an toàn', 'SAFETY_SENSOR', 'safety', 1, false, true, true, 2),
	('RP-4W-CW', 'MACHINE', 'CONTROLLER', 'Bộ điều khiển máy', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-4W-CW', 'MACHINE', 'SAFETY', 'Cảm biến an toàn', 'SAFETY_SENSOR', 'safety', 1, false, true, true, 2),
	('RP-SELF_WASH', 'BAY', 'CONTROLLER', 'Bộ điều khiển khoang', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-AUTOMATIC_WASH', 'MACHINE', 'CONTROLLER', 'Bộ điều khiển máy', 'MCU_PLC', 'controller', 1, false, true, false, 1),
	('RP-AUTOMATIC_WASH', 'MACHINE', 'SAFETY', 'Cảm biến an toàn', 'SAFETY_SENSOR', 'safety', 1, false, true, true, 2)
) AS "v" ("code","item_key","key","name","device","role","quantity","adjustable","required","safety","sort")
INNER JOIN "resource_profiles" AS "p" ON "p"."code" = "v"."code" AND "p"."version" = 1
INNER JOIN "resource_profile_items" AS "i" ON "i"."profile_id" = "p"."id" AND "i"."item_key" = "v"."item_key";
--> statement-breakpoint
UPDATE "devices" SET "device_type_code" = "device_models"."device_type_code" FROM "device_models" WHERE "device_models"."code" = "devices"."device_model_code";
