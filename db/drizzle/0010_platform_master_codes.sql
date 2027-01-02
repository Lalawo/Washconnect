CREATE TABLE "partner_types" (
	"type_code" text PRIMARY KEY NOT NULL,
	"type_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_types_code_check" CHECK ("partner_types"."type_code" in ('COMPANY_OWNED', 'FRANCHISE', 'MANAGED_OPERATOR')),
	CONSTRAINT "partner_types_status_check" CHECK ("partner_types"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "platform_wash_models" (
	"model_code" text PRIMARY KEY NOT NULL,
	"model_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_wash_models_code_check" CHECK ("platform_wash_models"."model_code" in ('SELF_WASH', 'AUTOMATIC_WASH')),
	CONSTRAINT "platform_wash_models_status_check" CHECK ("platform_wash_models"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_types" (
	"type_code" text PRIMARY KEY NOT NULL,
	"type_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_types_code_check" CHECK ("vehicle_types"."type_code" in ('MOTORCYCLE', 'CAR')),
	CONSTRAINT "vehicle_types_status_check" CHECK ("vehicle_types"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "canonical_vehicle_type_code" text;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "partner_type_code" text;--> statement-breakpoint
ALTER TABLE "wash_models" ADD COLUMN "platform_model_code" text;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_canonical_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("canonical_vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_partner_type_code_partner_types_type_code_fk" FOREIGN KEY ("partner_type_code") REFERENCES "public"."partner_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_models" ADD CONSTRAINT "wash_models_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vehicles_canonical_type_idx" ON "vehicles" USING btree ("canonical_vehicle_type_code");--> statement-breakpoint
CREATE INDEX "partners_type_status_idx" ON "partners" USING btree ("partner_type_code","status");--> statement-breakpoint
CREATE INDEX "wash_models_platform_code_idx" ON "wash_models" USING btree ("platform_model_code");--> statement-breakpoint
INSERT INTO "partner_types" ("type_code", "type_name", "description")
VALUES
  ('COMPANY_OWNED', 'Sở hữu công ty', 'Địa điểm do nền tảng sở hữu và vận hành.'),
  ('FRANCHISE', 'Nhượng quyền', 'Đối tác vận hành theo hợp đồng nhượng quyền.'),
  ('MANAGED_OPERATOR', 'Đơn vị vận hành quản lý', 'Đối tác được ủy quyền quản lý hoạt động.')
ON CONFLICT ("type_code") DO NOTHING;--> statement-breakpoint
INSERT INTO "vehicle_types" ("type_code", "type_name", "description")
VALUES
  ('MOTORCYCLE', 'Xe máy', 'Phương tiện thuộc nhóm xe máy.'),
  ('CAR', 'Ô tô', 'Phương tiện thuộc nhóm ô tô.')
ON CONFLICT ("type_code") DO NOTHING;--> statement-breakpoint
INSERT INTO "platform_wash_models" ("model_code", "model_name", "description")
VALUES
  ('SELF_WASH', 'Rửa tự phục vụ', 'Khách hàng tự thao tác tại điểm rửa.'),
  ('AUTOMATIC_WASH', 'Rửa tự động', 'Quy trình rửa được thực hiện bằng hệ thống tự động.')
ON CONFLICT ("model_code") DO NOTHING;--> statement-breakpoint
UPDATE "vehicles"
SET "canonical_vehicle_type_code" = CASE
  WHEN lower(trim("vehicle_type")) IN ('motorcycle', 'scooter', 'big_bike') THEN 'MOTORCYCLE'
  WHEN lower(trim("vehicle_type")) = 'car' THEN 'CAR'
  ELSE NULL
END
WHERE "canonical_vehicle_type_code" IS NULL
  AND lower(trim("vehicle_type")) IN ('motorcycle', 'scooter', 'big_bike', 'car');