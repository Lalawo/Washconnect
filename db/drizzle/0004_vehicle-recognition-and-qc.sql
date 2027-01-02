CREATE TABLE "anpr_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"lane_id" uuid,
	"source" text NOT NULL,
	"external_event_id" text NOT NULL,
	"raw_plate" text NOT NULL,
	"normalized_plate" text NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"processing_status" text DEFAULT 'review_required' NOT NULL,
	"received_by" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "anpr_events_source_check" CHECK ("anpr_events"."source" in ('demo', 'manual', 'provider')),
	CONSTRAINT "anpr_events_processing_status_check" CHECK ("anpr_events"."processing_status" in ('review_required', 'accepted', 'rejected')),
	CONSTRAINT "anpr_events_raw_plate_check" CHECK (length(trim("anpr_events"."raw_plate")) between 2 and 20),
	CONSTRAINT "anpr_events_normalized_plate_check" CHECK (length(trim("anpr_events"."normalized_plate")) between 2 and 20)
);
--> statement-breakpoint
CREATE TABLE "anpr_review_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"result_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"accepted_plate" text,
	"reason" text DEFAULT '' NOT NULL,
	"master_update_confirmed" boolean DEFAULT false NOT NULL,
	"master_vehicle_id" integer,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "anpr_review_decisions_event_id_unique" UNIQUE("event_id"),
	CONSTRAINT "anpr_review_decisions_decision_check" CHECK ("anpr_review_decisions"."decision" in ('accepted', 'rejected')),
	CONSTRAINT "anpr_review_decisions_plate_check" CHECK ("anpr_review_decisions"."decision" = 'rejected' or ("anpr_review_decisions"."accepted_plate" is not null and length(trim("anpr_review_decisions"."accepted_plate")) between 2 and 20)),
	CONSTRAINT "anpr_review_decisions_rejection_reason_check" CHECK ("anpr_review_decisions"."decision" <> 'rejected' or length(trim("anpr_review_decisions"."reason")) > 0),
	CONSTRAINT "anpr_review_decisions_master_confirmation_check" CHECK ("anpr_review_decisions"."master_update_confirmed" = false or ("anpr_review_decisions"."decision" = 'accepted' and "anpr_review_decisions"."master_vehicle_id" is not null and length(trim("anpr_review_decisions"."reason")) > 0))
);
--> statement-breakpoint
CREATE TABLE "vehicle_recognition_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"provider_code" text NOT NULL,
	"provider_label" text NOT NULL,
	"recognized_plate" text NOT NULL,
	"normalized_plate" text NOT NULL,
	"confidence" integer NOT NULL,
	"candidate_vehicle_id" integer,
	"result_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_recognition_results_confidence_check" CHECK ("vehicle_recognition_results"."confidence" between 0 and 100),
	CONSTRAINT "vehicle_recognition_results_plate_check" CHECK (length(trim("vehicle_recognition_results"."normalized_plate")) between 2 and 20)
);
--> statement-breakpoint
CREATE TABLE "visit_exit_validations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" integer NOT NULL,
	"location_id" uuid NOT NULL,
	"result" text NOT NULL,
	"checked_plate" text NOT NULL,
	"keys_returned" boolean NOT NULL,
	"blockers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"override_reason" text,
	"validated_by" uuid,
	"validated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visit_exit_validations_visit_id_unique" UNIQUE("visit_id"),
	CONSTRAINT "visit_exit_validations_result_check" CHECK ("visit_exit_validations"."result" in ('released', 'overridden')),
	CONSTRAINT "visit_exit_validations_plate_check" CHECK (length(trim("visit_exit_validations"."checked_plate")) between 2 and 20),
	CONSTRAINT "visit_exit_validations_override_reason_check" CHECK ("visit_exit_validations"."result" <> 'overridden' or length(trim(coalesce("visit_exit_validations"."override_reason", ''))) > 0),
	CONSTRAINT "visit_exit_validations_release_check" CHECK ("visit_exit_validations"."result" <> 'released' or jsonb_array_length("visit_exit_validations"."blockers") = 0)
);
--> statement-breakpoint
CREATE TABLE "visit_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" integer NOT NULL,
	"location_id" uuid NOT NULL,
	"recipient_name" text NOT NULL,
	"relationship" text DEFAULT 'customer' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visit_handovers_visit_id_unique" UNIQUE("visit_id"),
	CONSTRAINT "visit_handovers_recipient_name_check" CHECK (length(trim("visit_handovers"."recipient_name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "visit_quality_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" integer NOT NULL,
	"location_id" uuid NOT NULL,
	"attempt_number" integer NOT NULL,
	"result" text NOT NULL,
	"checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visit_quality_checks_result_check" CHECK ("visit_quality_checks"."result" in ('pass', 'fail')),
	CONSTRAINT "visit_quality_checks_attempt_check" CHECK ("visit_quality_checks"."attempt_number" > 0),
	CONSTRAINT "visit_quality_checks_fail_reason_check" CHECK ("visit_quality_checks"."result" <> 'fail' or length(trim("visit_quality_checks"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "visit_reworks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" integer NOT NULL,
	"location_id" uuid NOT NULL,
	"quality_check_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"requested_by" uuid,
	"completed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "visit_reworks_reason_check" CHECK (length(trim("visit_reworks"."reason")) > 0),
	CONSTRAINT "visit_reworks_status_check" CHECK ("visit_reworks"."status" in ('open', 'in_progress', 'completed', 'cancelled')),
	CONSTRAINT "visit_reworks_completion_check" CHECK (("visit_reworks"."status" in ('open', 'in_progress') and "visit_reworks"."completed_at" is null) or ("visit_reworks"."status" in ('completed', 'cancelled') and "visit_reworks"."completed_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "wash_visit_status_histories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" integer NOT NULL,
	"location_id" uuid NOT NULL,
	"previous_status" text,
	"next_status" text NOT NULL,
	"action" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_visit_status_histories_next_status_check" CHECK ("wash_visit_status_histories"."next_status" in ('waiting', 'assigned', 'washing', 'quality', 'ready', 'handed', 'exited')),
	CONSTRAINT "wash_visit_status_histories_previous_status_check" CHECK ("wash_visit_status_histories"."previous_status" is null or "wash_visit_status_histories"."previous_status" in ('waiting', 'assigned', 'washing', 'quality', 'ready', 'handed', 'exited'))
);
--> statement-breakpoint
ALTER TABLE "wash_visits" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD COLUMN "anpr_event_id" uuid;--> statement-breakpoint
UPDATE "wash_visits" AS visit
SET "location_id" = location."id"
FROM "locations" AS location
WHERE visit."location_id" IS NULL
  AND location."legacy_branch_id" = visit."branch_id";--> statement-breakpoint
INSERT INTO "wash_visit_status_histories"
  ("visit_id", "location_id", "previous_status", "next_status", "action", "reason", "created_at")
SELECT visit."id", visit."location_id", NULL, visit."status", 'migration_baseline',
       'Trạng thái hiện tại khi bổ sung lịch sử workflow.', COALESCE(visit."updated_at", visit."created_at")
FROM "wash_visits" AS visit
WHERE visit."location_id" IS NOT NULL
  AND visit."status" IN ('waiting', 'assigned', 'washing', 'quality', 'ready', 'handed', 'exited');--> statement-breakpoint
INSERT INTO "permissions" ("permission_code", "module", "action", "description", "status")
VALUES ('operations.exit_override', 'operations', 'exit_override', 'Override exit blockers with a recorded reason.', 'active')
ON CONFLICT ("permission_code") DO NOTHING;--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id", "allowed")
SELECT role."id", permission."id", true
FROM "roles" AS role
CROSS JOIN "permissions" AS permission
WHERE role."role_code" = 'platform_super_admin'
  AND permission."permission_code" = 'operations.exit_override'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;--> statement-breakpoint
CREATE UNIQUE INDEX "anpr_events_id_location_unique" ON "anpr_events" USING btree ("id","location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_recognition_results_id_event_location_unique" ON "vehicle_recognition_results" USING btree ("id","event_id","location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_quality_checks_id_visit_location_unique" ON "visit_quality_checks" USING btree ("id","visit_id","location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_visits_id_location_unique" ON "wash_visits" USING btree ("id","location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "location_lanes_id_location_unique" ON "location_lanes" USING btree ("id","location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "anpr_events_location_source_external_unique" ON "anpr_events" USING btree ("location_id","source","external_event_id");--> statement-breakpoint
CREATE INDEX "anpr_events_location_status_captured_idx" ON "anpr_events" USING btree ("location_id","processing_status","captured_at");--> statement-breakpoint
CREATE UNIQUE INDEX "anpr_review_decisions_id_event_location_unique" ON "anpr_review_decisions" USING btree ("id","event_id","location_id");--> statement-breakpoint
CREATE INDEX "vehicle_recognition_results_event_created_idx" ON "vehicle_recognition_results" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE INDEX "visit_exit_validations_location_validated_idx" ON "visit_exit_validations" USING btree ("location_id","validated_at");--> statement-breakpoint
CREATE INDEX "visit_handovers_location_confirmed_idx" ON "visit_handovers" USING btree ("location_id","confirmed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_quality_checks_visit_attempt_unique" ON "visit_quality_checks" USING btree ("visit_id","attempt_number");--> statement-breakpoint
CREATE INDEX "visit_quality_checks_location_result_created_idx" ON "visit_quality_checks" USING btree ("location_id","result","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_reworks_quality_check_unique" ON "visit_reworks" USING btree ("quality_check_id");--> statement-breakpoint
CREATE INDEX "visit_reworks_location_status_created_idx" ON "visit_reworks" USING btree ("location_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_reworks_active_visit_unique" ON "visit_reworks" USING btree ("visit_id") WHERE "visit_reworks"."status" in ('open', 'in_progress');--> statement-breakpoint
CREATE INDEX "wash_visit_status_histories_location_created_idx" ON "wash_visit_status_histories" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE INDEX "wash_visit_status_histories_visit_created_idx" ON "wash_visit_status_histories" USING btree ("visit_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_visits_anpr_event_unique" ON "wash_visits" USING btree ("anpr_event_id") WHERE "wash_visits"."anpr_event_id" is not null;--> statement-breakpoint
ALTER TABLE "anpr_events" ADD CONSTRAINT "anpr_events_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anpr_events" ADD CONSTRAINT "anpr_events_received_by_app_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anpr_events" ADD CONSTRAINT "anpr_events_lane_location_fk" FOREIGN KEY ("lane_id","location_id") REFERENCES "public"."location_lanes"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anpr_review_decisions" ADD CONSTRAINT "anpr_review_decisions_event_id_anpr_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."anpr_events"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anpr_review_decisions" ADD CONSTRAINT "anpr_review_decisions_master_vehicle_id_vehicles_id_fk" FOREIGN KEY ("master_vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anpr_review_decisions" ADD CONSTRAINT "anpr_review_decisions_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anpr_review_decisions" ADD CONSTRAINT "anpr_review_decisions_event_location_fk" FOREIGN KEY ("event_id","location_id") REFERENCES "public"."anpr_events"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anpr_review_decisions" ADD CONSTRAINT "anpr_review_decisions_result_event_location_fk" FOREIGN KEY ("result_id","event_id","location_id") REFERENCES "public"."vehicle_recognition_results"("id","event_id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_recognition_results" ADD CONSTRAINT "vehicle_recognition_results_candidate_vehicle_id_vehicles_id_fk" FOREIGN KEY ("candidate_vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_recognition_results" ADD CONSTRAINT "vehicle_recognition_results_event_location_fk" FOREIGN KEY ("event_id","location_id") REFERENCES "public"."anpr_events"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_exit_validations" ADD CONSTRAINT "visit_exit_validations_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_exit_validations" ADD CONSTRAINT "visit_exit_validations_validated_by_app_users_id_fk" FOREIGN KEY ("validated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_exit_validations" ADD CONSTRAINT "visit_exit_validations_visit_location_fk" FOREIGN KEY ("visit_id","location_id") REFERENCES "public"."wash_visits"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_handovers" ADD CONSTRAINT "visit_handovers_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_handovers" ADD CONSTRAINT "visit_handovers_confirmed_by_app_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_handovers" ADD CONSTRAINT "visit_handovers_visit_location_fk" FOREIGN KEY ("visit_id","location_id") REFERENCES "public"."wash_visits"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_quality_checks" ADD CONSTRAINT "visit_quality_checks_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_quality_checks" ADD CONSTRAINT "visit_quality_checks_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_quality_checks" ADD CONSTRAINT "visit_quality_checks_visit_location_fk" FOREIGN KEY ("visit_id","location_id") REFERENCES "public"."wash_visits"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_reworks" ADD CONSTRAINT "visit_reworks_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_reworks" ADD CONSTRAINT "visit_reworks_requested_by_app_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_reworks" ADD CONSTRAINT "visit_reworks_completed_by_app_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_reworks" ADD CONSTRAINT "visit_reworks_visit_location_fk" FOREIGN KEY ("visit_id","location_id") REFERENCES "public"."wash_visits"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_reworks" ADD CONSTRAINT "visit_reworks_quality_visit_location_fk" FOREIGN KEY ("quality_check_id","visit_id","location_id") REFERENCES "public"."visit_quality_checks"("id","visit_id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visit_status_histories" ADD CONSTRAINT "wash_visit_status_histories_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visit_status_histories" ADD CONSTRAINT "wash_visit_status_histories_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visit_status_histories" ADD CONSTRAINT "wash_visit_status_histories_visit_location_fk" FOREIGN KEY ("visit_id","location_id") REFERENCES "public"."wash_visits"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD CONSTRAINT "wash_visits_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD CONSTRAINT "wash_visits_anpr_event_location_fk" FOREIGN KEY ("anpr_event_id","location_id") REFERENCES "public"."anpr_events"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD CONSTRAINT "wash_visits_anpr_event_location_check" CHECK ("wash_visits"."anpr_event_id" is null or "wash_visits"."location_id" is not null);