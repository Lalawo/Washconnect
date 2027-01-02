CREATE TABLE "organization_types" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_types_code_check" CHECK ("organization_types"."code" ~ '^[A-Z][A-Z0-9_]{1,49}$'),
	CONSTRAINT "organization_types_status_check" CHECK ("organization_types"."status" in ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "system_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"role_id" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"scope_id" uuid,
	"access_level" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"invited_by" uuid,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_invitations_email_check" CHECK ("user_invitations"."email" = lower("user_invitations"."email")),
	CONSTRAINT "user_invitations_status_check" CHECK ("user_invitations"."status" in ('pending', 'accepted', 'revoked')),
	CONSTRAINT "user_invitations_level_check" CHECK ("user_invitations"."access_level" in ('VIEW', 'MANAGE', 'ADMIN')),
	CONSTRAINT "user_invitations_scope_check" CHECK (("user_invitations"."scope_type" = 'PLATFORM' and "user_invitations"."scope_id" is null) or ("user_invitations"."scope_type" in ('ORGANIZATION', 'PARTNER', 'BRAND', 'LOCATION') and "user_invitations"."scope_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "organization_type_code" text;--> statement-breakpoint
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_invited_by_app_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_accepted_by_app_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_revoked_by_app_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_invitations_email_status_idx" ON "user_invitations" USING btree ("email","status");--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_organization_type_code_organization_types_code_fk" FOREIGN KEY ("organization_type_code") REFERENCES "public"."organization_types"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
INSERT INTO "organization_types" ("code", "name", "description", "sort_order") VALUES
  ('CHAIN_OPERATOR', 'Đơn vị vận hành chuỗi', 'Tổ chức sở hữu và trực tiếp vận hành chuỗi trạm.', 10),
  ('COMPANY', 'Doanh nghiệp', 'Công ty hợp tác hoặc nhận nhượng quyền.', 20),
  ('BUSINESS_HOUSEHOLD', 'Hộ kinh doanh', 'Hộ kinh doanh cá thể có đăng ký.', 30),
  ('OTHER', 'Khác', 'Hình thức tổ chức khác.', 99)
ON CONFLICT ("code") DO NOTHING;
