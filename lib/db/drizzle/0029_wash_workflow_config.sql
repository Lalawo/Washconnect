CREATE TABLE "wash_session_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"machine_session_id" uuid NOT NULL,
	"sequence_no" integer NOT NULL,
	"stage_code" text NOT NULL,
	"stage_name" text NOT NULL,
	"control_type" text NOT NULL,
	"device_function" text,
	"target_duration_sec" integer NOT NULL,
	"min_duration_sec" integer DEFAULT 0 NOT NULL,
	"warning_before_sec" integer DEFAULT 0 NOT NULL,
	"timeout_action" text NOT NULL,
	"auto_complete" boolean NOT NULL,
	"auto_advance" boolean NOT NULL,
	"confirmation_by" text NOT NULL,
	"pause_allowed" boolean NOT NULL,
	"overtime_limit_sec" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"started_at" timestamp with time zone,
	"paused_at" timestamp with time zone,
	"accumulated_paused_sec" integer DEFAULT 0 NOT NULL,
	"extended_sec" integer DEFAULT 0 NOT NULL,
	"timeout_recorded_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"actual_duration_sec" integer,
	"overtime_sec" integer,
	"completed_by" text,
	"completion_source" text,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_session_steps_status_check" CHECK ("wash_session_steps"."status" in ('pending', 'running', 'paused', 'completed', 'skipped', 'timed_out', 'failed')),
	CONSTRAINT "wash_session_steps_control_check" CHECK ("wash_session_steps"."control_type" in ('TIMER', 'DEVICE', 'MANUAL', 'TIMER_DEVICE')),
	CONSTRAINT "wash_session_steps_timeout_check" CHECK ("wash_session_steps"."timeout_action" in ('advance', 'wait', 'end_session', 'fault')),
	CONSTRAINT "wash_session_steps_source_check" CHECK ("wash_session_steps"."completion_source" is null or "wash_session_steps"."completion_source" in ('timer', 'device', 'customer', 'staff', 'system')),
	CONSTRAINT "wash_session_steps_durations_check" CHECK ("wash_session_steps"."target_duration_sec" >= 0 and "wash_session_steps"."accumulated_paused_sec" >= 0 and "wash_session_steps"."extended_sec" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wash_stage_duration_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"stage_code" text NOT NULL,
	"target_duration_sec" integer NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_stage_duration_overrides_duration_check" CHECK ("wash_stage_duration_overrides"."target_duration_sec" >= 0 and "wash_stage_duration_overrides"."target_duration_sec" <= 3600)
);
--> statement-breakpoint
CREATE TABLE "wash_stage_timer_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_step_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"event_at" timestamp with time zone DEFAULT now() NOT NULL,
	"remaining_seconds" integer,
	"source" text NOT NULL,
	"actor_id" text,
	"device_event_key" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_stage_timer_events_type_check" CHECK ("wash_stage_timer_events"."event_type" in ('start', 'pause', 'resume', 'warning', 'timeout', 'complete', 'skip', 'extend', 'override', 'fault'))
);
--> statement-breakpoint
CREATE TABLE "wash_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stage_code" text NOT NULL,
	"stage_name" text NOT NULL,
	"stage_category" text DEFAULT 'other' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"default_duration_sec" integer DEFAULT 30 NOT NULL,
	"min_duration_sec" integer DEFAULT 0 NOT NULL,
	"max_duration_sec" integer DEFAULT 600 NOT NULL,
	"control_type" text DEFAULT 'TIMER' NOT NULL,
	"requires_device" boolean DEFAULT false NOT NULL,
	"requires_confirmation" boolean DEFAULT false NOT NULL,
	"auto_advance" boolean DEFAULT true NOT NULL,
	"device_function" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_stages_code_check" CHECK ("wash_stages"."stage_code" ~ '^[A-Z][A-Z0-9_]{1,49}$'),
	CONSTRAINT "wash_stages_category_check" CHECK ("wash_stages"."stage_category" in ('water', 'chemical', 'manual', 'machine', 'positioning', 'confirmation', 'exit', 'other')),
	CONSTRAINT "wash_stages_duration_check" CHECK (0 <= "wash_stages"."min_duration_sec" and "wash_stages"."min_duration_sec" <= "wash_stages"."default_duration_sec" and "wash_stages"."default_duration_sec" <= "wash_stages"."max_duration_sec" and "wash_stages"."max_duration_sec" <= 3600),
	CONSTRAINT "wash_stages_control_check" CHECK ("wash_stages"."control_type" in ('TIMER', 'DEVICE', 'MANUAL', 'TIMER_DEVICE')),
	CONSTRAINT "wash_stages_status_check" CHECK ("wash_stages"."status" in ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "wash_workflow_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workflow_id" uuid NOT NULL,
	"pinned_version_id" uuid,
	"scope_type" text NOT NULL,
	"partner_id" uuid,
	"location_id" uuid,
	"is_default" boolean DEFAULT false NOT NULL,
	"allow_override" boolean DEFAULT false NOT NULL,
	"max_adjustment_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"status" text DEFAULT 'pending_approval' NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_workflow_assignments_scope_type_check" CHECK ("wash_workflow_assignments"."scope_type" in ('PLATFORM', 'PARTNER', 'SITE')),
	CONSTRAINT "wash_workflow_assignments_scope_check" CHECK (("wash_workflow_assignments"."scope_type" = 'PLATFORM' and "wash_workflow_assignments"."partner_id" is null and "wash_workflow_assignments"."location_id" is null)
        or ("wash_workflow_assignments"."scope_type" = 'PARTNER' and "wash_workflow_assignments"."partner_id" is not null and "wash_workflow_assignments"."location_id" is null)
        or ("wash_workflow_assignments"."scope_type" = 'SITE' and "wash_workflow_assignments"."location_id" is not null)),
	CONSTRAINT "wash_workflow_assignments_percent_check" CHECK ("wash_workflow_assignments"."max_adjustment_percent" >= 0 and "wash_workflow_assignments"."max_adjustment_percent" <= 100),
	CONSTRAINT "wash_workflow_assignments_status_check" CHECK ("wash_workflow_assignments"."status" in ('pending_approval', 'active', 'inactive')),
	CONSTRAINT "wash_workflow_assignments_dates_check" CHECK ("wash_workflow_assignments"."effective_to" is null or "wash_workflow_assignments"."effective_to" > "wash_workflow_assignments"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "wash_workflow_change_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wash_workflow_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workflow_version_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"sequence_no" integer NOT NULL,
	"stage_code" text NOT NULL,
	"stage_name" text NOT NULL,
	"duration_mode" text DEFAULT 'FIXED' NOT NULL,
	"target_duration_sec" integer DEFAULT 0 NOT NULL,
	"min_duration_sec" integer DEFAULT 0 NOT NULL,
	"max_duration_sec" integer DEFAULT 600 NOT NULL,
	"countdown_enabled" boolean DEFAULT true NOT NULL,
	"auto_start" boolean DEFAULT false NOT NULL,
	"auto_complete" boolean DEFAULT false NOT NULL,
	"auto_advance" boolean DEFAULT true NOT NULL,
	"requires_confirmation" boolean DEFAULT false NOT NULL,
	"confirmation_by" text DEFAULT 'any' NOT NULL,
	"control_type" text NOT NULL,
	"device_function" text,
	"warning_before_sec" integer DEFAULT 0 NOT NULL,
	"timeout_action" text DEFAULT 'wait' NOT NULL,
	"pause_allowed" boolean DEFAULT false NOT NULL,
	"overtime_limit_sec" integer,
	CONSTRAINT "wash_workflow_stages_sequence_check" CHECK ("wash_workflow_stages"."sequence_no" > 0),
	CONSTRAINT "wash_workflow_stages_mode_check" CHECK ("wash_workflow_stages"."duration_mode" in ('FIXED', 'RANGE', 'MANUAL')),
	CONSTRAINT "wash_workflow_stages_duration_check" CHECK (0 <= "wash_workflow_stages"."min_duration_sec" and "wash_workflow_stages"."min_duration_sec" <= "wash_workflow_stages"."target_duration_sec" and "wash_workflow_stages"."target_duration_sec" <= "wash_workflow_stages"."max_duration_sec" and "wash_workflow_stages"."max_duration_sec" <= 3600),
	CONSTRAINT "wash_workflow_stages_control_check" CHECK ("wash_workflow_stages"."control_type" in ('TIMER', 'DEVICE', 'MANUAL', 'TIMER_DEVICE')),
	CONSTRAINT "wash_workflow_stages_timeout_check" CHECK ("wash_workflow_stages"."timeout_action" in ('advance', 'wait', 'end_session', 'fault')),
	CONSTRAINT "wash_workflow_stages_confirmation_check" CHECK ("wash_workflow_stages"."confirmation_by" in ('customer', 'staff', 'any')),
	CONSTRAINT "wash_workflow_stages_warning_check" CHECK ("wash_workflow_stages"."warning_before_sec" >= 0),
	CONSTRAINT "wash_workflow_stages_overtime_check" CHECK ("wash_workflow_stages"."overtime_limit_sec" is null or "wash_workflow_stages"."overtime_limit_sec" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wash_workflow_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workflow_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"version_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"total_target_duration_sec" integer DEFAULT 0 NOT NULL,
	"change_note" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_workflow_versions_no_check" CHECK ("wash_workflow_versions"."version_no" > 0),
	CONSTRAINT "wash_workflow_versions_status_check" CHECK ("wash_workflow_versions"."status" in ('draft', 'published', 'retired')),
	CONSTRAINT "wash_workflow_versions_total_check" CHECK ("wash_workflow_versions"."total_target_duration_sec" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wash_workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workflow_code" text NOT NULL,
	"workflow_name" text NOT NULL,
	"platform_model_code" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"allow_manual_override" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_workflows_code_check" CHECK ("wash_workflows"."workflow_code" ~ '^[A-Z0-9][A-Z0-9_-]{1,49}$'),
	CONSTRAINT "wash_workflows_status_check" CHECK ("wash_workflows"."status" in ('active', 'inactive'))
);
--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "wash_model" text;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "workflow_version_id" uuid;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "workflow_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "cash_received" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wash_session_steps" ADD CONSTRAINT "wash_session_steps_machine_session_id_machine_sessions_id_fk" FOREIGN KEY ("machine_session_id") REFERENCES "public"."machine_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_stage_duration_overrides" ADD CONSTRAINT "wash_stage_duration_overrides_assignment_id_wash_workflow_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."wash_workflow_assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_stage_duration_overrides" ADD CONSTRAINT "wash_stage_duration_overrides_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_stage_timer_events" ADD CONSTRAINT "wash_stage_timer_events_session_step_id_wash_session_steps_id_fk" FOREIGN KEY ("session_step_id") REFERENCES "public"."wash_session_steps"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_assignments" ADD CONSTRAINT "wash_workflow_assignments_workflow_id_wash_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."wash_workflows"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_assignments" ADD CONSTRAINT "wash_workflow_assignments_pinned_version_id_wash_workflow_versions_id_fk" FOREIGN KEY ("pinned_version_id") REFERENCES "public"."wash_workflow_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_assignments" ADD CONSTRAINT "wash_workflow_assignments_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_assignments" ADD CONSTRAINT "wash_workflow_assignments_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_assignments" ADD CONSTRAINT "wash_workflow_assignments_approved_by_app_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_assignments" ADD CONSTRAINT "wash_workflow_assignments_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_change_logs" ADD CONSTRAINT "wash_workflow_change_logs_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_stages" ADD CONSTRAINT "wash_workflow_stages_workflow_version_id_wash_workflow_versions_id_fk" FOREIGN KEY ("workflow_version_id") REFERENCES "public"."wash_workflow_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_stages" ADD CONSTRAINT "wash_workflow_stages_stage_id_wash_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."wash_stages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_versions" ADD CONSTRAINT "wash_workflow_versions_workflow_id_wash_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."wash_workflows"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_versions" ADD CONSTRAINT "wash_workflow_versions_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflow_versions" ADD CONSTRAINT "wash_workflow_versions_published_by_app_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflows" ADD CONSTRAINT "wash_workflows_platform_model_code_platform_wash_models_model_code_fk" FOREIGN KEY ("platform_model_code") REFERENCES "public"."platform_wash_models"("model_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_workflows" ADD CONSTRAINT "wash_workflows_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wash_session_steps_sequence_unique" ON "wash_session_steps" USING btree ("machine_session_id","sequence_no");--> statement-breakpoint
CREATE INDEX "wash_session_steps_stage_completed_idx" ON "wash_session_steps" USING btree ("stage_code","completed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_stage_duration_overrides_unique" ON "wash_stage_duration_overrides" USING btree ("assignment_id","stage_code");--> statement-breakpoint
CREATE INDEX "wash_stage_timer_events_step_idx" ON "wash_stage_timer_events" USING btree ("session_step_id","event_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_stage_timer_events_device_key_unique" ON "wash_stage_timer_events" USING btree ("device_event_key") WHERE "wash_stage_timer_events"."device_event_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "wash_stages_code_unique" ON "wash_stages" USING btree ("stage_code");--> statement-breakpoint
CREATE INDEX "wash_workflow_assignments_scope_idx" ON "wash_workflow_assignments" USING btree ("scope_type","partner_id","location_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflow_assignments_platform_unique" ON "wash_workflow_assignments" USING btree ("workflow_id") WHERE "wash_workflow_assignments"."scope_type" = 'PLATFORM' and "wash_workflow_assignments"."status" <> 'inactive';--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflow_assignments_partner_unique" ON "wash_workflow_assignments" USING btree ("workflow_id","partner_id") WHERE "wash_workflow_assignments"."scope_type" = 'PARTNER' and "wash_workflow_assignments"."status" <> 'inactive';--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflow_assignments_site_unique" ON "wash_workflow_assignments" USING btree ("workflow_id","location_id") WHERE "wash_workflow_assignments"."scope_type" = 'SITE' and "wash_workflow_assignments"."status" <> 'inactive';--> statement-breakpoint
CREATE INDEX "wash_workflow_change_logs_entity_idx" ON "wash_workflow_change_logs" USING btree ("entity_type","entity_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflow_stages_sequence_unique" ON "wash_workflow_stages" USING btree ("workflow_version_id","sequence_no");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflow_versions_no_unique" ON "wash_workflow_versions" USING btree ("workflow_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflow_versions_one_draft" ON "wash_workflow_versions" USING btree ("workflow_id") WHERE "wash_workflow_versions"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflow_versions_one_published" ON "wash_workflow_versions" USING btree ("workflow_id") WHERE "wash_workflow_versions"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "wash_workflows_code_unique" ON "wash_workflows" USING btree ("workflow_code");--> statement-breakpoint
CREATE INDEX "wash_workflows_model_idx" ON "wash_workflows" USING btree ("platform_model_code","status");--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_wash_model_check" CHECK ("machine_sessions"."wash_model" is null or "machine_sessions"."wash_model" in ('SELF_WASH', 'AUTOMATIC_WASH'));--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_cash_received_check" CHECK ("machine_sessions"."cash_received" >= 0);--> statement-breakpoint
INSERT INTO "wash_stages" ("stage_code", "stage_name", "stage_category", "description", "default_duration_sec", "min_duration_sec", "max_duration_sec", "control_type", "requires_device", "requires_confirmation", "auto_advance", "device_function")
VALUES
  ('PRE_RINSE', 'Xịt nước', 'water', 'Xịt nước làm ướt và trôi bụi bẩn.', 30, 10, 180, 'TIMER_DEVICE', true, false, true, 'WATER'),
  ('FOAM', 'Xịt xà phòng', 'chemical', 'Phủ bọt xà phòng lên thân xe.', 20, 10, 180, 'TIMER_DEVICE', true, false, true, 'FOAM'),
  ('BRUSH_WASH', 'Tự lấy cọ chà rửa', 'manual', 'Khách tự dùng cọ chà rửa; bộ đếm chỉ để nhắc.', 60, 0, 600, 'MANUAL', false, true, true, NULL),
  ('ROTATING_BRUSH', 'Chổi quay', 'machine', 'Máy chạy chổi quay; chỉ tín hiệu máy mới xác nhận xong.', 40, 10, 600, 'DEVICE', true, false, true, 'BRUSH'),
  ('FINAL_RINSE', 'Xịt nước lần cuối', 'water', 'Xịt nước sạch lần cuối.', 30, 10, 180, 'TIMER_DEVICE', true, false, true, 'WATER'),
  ('VEHICLE_POSITIONING', 'Đưa xe vào vị trí', 'positioning', 'Cảm biến xác nhận xe vào đúng vị trí trong buồng rửa.', 30, 0, 300, 'DEVICE', true, false, true, NULL),
  ('MACHINE_COMPLETED', 'Máy báo hoàn tất', 'machine', 'Bộ điều khiển báo chu trình đã chạy xong.', 10, 0, 120, 'DEVICE', true, false, true, NULL),
  ('VEHICLE_EXIT', 'Đưa xe ra khỏi khu vực', 'exit', 'Xe rời khỏi buồng/khoang rửa.', 30, 0, 300, 'DEVICE', true, false, true, NULL),
  ('COMPLETION_CHECK', 'Xác nhận hoàn thành', 'confirmation', 'Khách hoặc nhân viên xác nhận đã rửa xong.', 10, 0, 300, 'MANUAL', false, true, true, NULL)
ON CONFLICT ("stage_code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "wash_workflows" ("workflow_code", "workflow_name", "platform_model_code", "description")
VALUES
  ('WF-SELF-001', 'Tự rửa tiêu chuẩn', 'SELF_WASH', 'Xịt nước, xịt xà phòng, tự chà cọ, xịt nước lần cuối, xác nhận xong.'),
  ('WF-AUTO-001', 'Rửa tự động tiêu chuẩn', 'AUTOMATIC_WASH', 'Vào vị trí, xịt nước, xà phòng, chổi quay, xịt nước lần cuối; máy báo xong là kết thúc.'),
  ('WF-AUTO-002', 'Rửa tự động cao cấp', 'AUTOMATIC_WASH', 'Như tiêu chuẩn nhưng xà phòng và chổi quay lâu hơn.')
ON CONFLICT ("workflow_code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "wash_workflow_versions" ("workflow_id", "version_no", "version_name", "status", "change_note", "published_at")
SELECT w."id", 1, 'Bản khởi tạo', 'published', 'Khởi tạo từ đặc tả docs/specs/wash-workflow.md', now()
FROM "wash_workflows" w
WHERE w."workflow_code" IN ('WF-SELF-001', 'WF-AUTO-001', 'WF-AUTO-002')
  AND NOT EXISTS (SELECT 1 FROM "wash_workflow_versions" v WHERE v."workflow_id" = w."id");
--> statement-breakpoint
INSERT INTO "wash_workflow_stages" (
  "workflow_version_id", "stage_id", "sequence_no", "stage_code", "stage_name", "duration_mode",
  "target_duration_sec", "min_duration_sec", "max_duration_sec", "auto_start", "auto_complete", "auto_advance",
  "requires_confirmation", "confirmation_by", "control_type", "device_function", "warning_before_sec",
  "timeout_action", "pause_allowed", "overtime_limit_sec"
)
SELECT v."id", s."id", seed.seq, s."stage_code", s."stage_name", seed.mode,
  seed.target, s."min_duration_sec", s."max_duration_sec", seed.seq = 1, seed.auto_complete, true,
  s."requires_confirmation", seed.confirm_by, s."control_type", s."device_function", seed.warning,
  seed.timeout_action, seed.pause_allowed, seed.overtime
FROM (VALUES
  ('WF-SELF-001', 1, 'PRE_RINSE', 'FIXED', 30, true, 'any', 5, 'advance', true, NULL::integer),
  ('WF-SELF-001', 2, 'FOAM', 'FIXED', 20, true, 'any', 5, 'advance', true, NULL),
  ('WF-SELF-001', 3, 'BRUSH_WASH', 'MANUAL', 60, false, 'customer', 10, 'wait', true, 300),
  ('WF-SELF-001', 4, 'FINAL_RINSE', 'FIXED', 30, true, 'any', 5, 'advance', true, NULL),
  ('WF-SELF-001', 5, 'COMPLETION_CHECK', 'MANUAL', 10, false, 'any', 0, 'end_session', false, 120),
  ('WF-AUTO-001', 1, 'VEHICLE_POSITIONING', 'RANGE', 30, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-001', 2, 'PRE_RINSE', 'FIXED', 20, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-001', 3, 'FOAM', 'FIXED', 15, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-001', 4, 'ROTATING_BRUSH', 'FIXED', 40, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-001', 5, 'FINAL_RINSE', 'FIXED', 20, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-001', 6, 'MACHINE_COMPLETED', 'FIXED', 10, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-002', 1, 'VEHICLE_POSITIONING', 'RANGE', 30, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-002', 2, 'PRE_RINSE', 'FIXED', 20, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-002', 3, 'FOAM', 'FIXED', 25, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-002', 4, 'ROTATING_BRUSH', 'FIXED', 70, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-002', 5, 'FINAL_RINSE', 'FIXED', 30, false, 'any', 0, 'wait', false, NULL),
  ('WF-AUTO-002', 6, 'MACHINE_COMPLETED', 'FIXED', 10, false, 'any', 0, 'wait', false, NULL)
) AS seed(workflow_code, seq, stage_code, mode, target, auto_complete, confirm_by, warning, timeout_action, pause_allowed, overtime)
JOIN "wash_workflows" w ON w."workflow_code" = seed.workflow_code
JOIN "wash_workflow_versions" v ON v."workflow_id" = w."id" AND v."version_no" = 1
JOIN "wash_stages" s ON s."stage_code" = seed.stage_code
ON CONFLICT ("workflow_version_id", "sequence_no") DO NOTHING;
--> statement-breakpoint
UPDATE "wash_workflow_versions" v
SET "total_target_duration_sec" = totals.total
FROM (SELECT "workflow_version_id", sum("target_duration_sec")::integer AS total FROM "wash_workflow_stages" GROUP BY 1) totals
WHERE totals."workflow_version_id" = v."id" AND v."version_no" = 1 AND v."total_target_duration_sec" = 0;
--> statement-breakpoint
INSERT INTO "wash_workflow_assignments" ("workflow_id", "scope_type", "is_default", "allow_override", "max_adjustment_percent", "status", "approved_at")
SELECT w."id", 'PLATFORM', w."workflow_code" IN ('WF-SELF-001', 'WF-AUTO-001'), true, 20, 'active', now()
FROM "wash_workflows" w
WHERE w."workflow_code" IN ('WF-SELF-001', 'WF-AUTO-001', 'WF-AUTO-002')
  AND NOT EXISTS (
    SELECT 1 FROM "wash_workflow_assignments" a
    WHERE a."workflow_id" = w."id" AND a."scope_type" = 'PLATFORM' AND a."status" <> 'inactive'
  );
