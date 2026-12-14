import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { machineSessionsTable } from "./deviceAutomation";
import { platformWashModelsTable } from "./platformMasters";
import { locationsTable, partnersTable } from "./tenancy";

/**
 * Wash workflow & stage duration configuration (docs/specs/wash-workflow.md).
 * Platform → Partner → Site inheritance; sessions copy a snapshot into wash_session_steps.
 */

export const WASH_CONTROL_TYPES = ["TIMER", "DEVICE", "MANUAL", "TIMER_DEVICE"] as const;
export type WashControlType = (typeof WASH_CONTROL_TYPES)[number];
export const WASH_TIMEOUT_ACTIONS = ["advance", "wait", "end_session", "fault"] as const;
export type WashTimeoutAction = (typeof WASH_TIMEOUT_ACTIONS)[number];

const controlCheck = (column: unknown) => sql`${column} in ('TIMER', 'DEVICE', 'MANUAL', 'TIMER_DEVICE')`;
const timeoutCheck = (column: unknown) => sql`${column} in ('advance', 'wait', 'end_session', 'fault')`;

export const washStagesTable = pgTable(
  "wash_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stageCode: text("stage_code").notNull(),
    stageName: text("stage_name").notNull(),
    stageCategory: text("stage_category").notNull().default("other"),
    description: text("description").notNull().default(""),
    defaultDurationSec: integer("default_duration_sec").notNull().default(30),
    minDurationSec: integer("min_duration_sec").notNull().default(0),
    maxDurationSec: integer("max_duration_sec").notNull().default(600),
    controlType: text("control_type").notNull().default("TIMER"),
    requiresDevice: boolean("requires_device").notNull().default(false),
    requiresConfirmation: boolean("requires_confirmation").notNull().default(false),
    autoAdvance: boolean("auto_advance").notNull().default(true),
    deviceFunction: text("device_function"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_stages_code_unique").on(table.stageCode),
    check("wash_stages_code_check", sql`${table.stageCode} ~ '^[A-Z][A-Z0-9_]{1,49}$'`),
    check(
      "wash_stages_category_check",
      sql`${table.stageCategory} in ('water', 'chemical', 'manual', 'machine', 'positioning', 'confirmation', 'exit', 'other')`,
    ),
    check(
      "wash_stages_duration_check",
      sql`0 <= ${table.minDurationSec} and ${table.minDurationSec} <= ${table.defaultDurationSec} and ${table.defaultDurationSec} <= ${table.maxDurationSec} and ${table.maxDurationSec} <= 3600`,
    ),
    check("wash_stages_control_check", controlCheck(table.controlType)),
    check("wash_stages_status_check", sql`${table.status} in ('active', 'inactive')`),
  ],
);

export const washWorkflowsTable = pgTable(
  "wash_workflows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowCode: text("workflow_code").notNull(),
    workflowName: text("workflow_name").notNull(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    description: text("description").notNull().default(""),
    allowManualOverride: boolean("allow_manual_override").notNull().default(true),
    status: text("status").notNull().default("active"),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_workflows_code_unique").on(table.workflowCode),
    index("wash_workflows_model_idx").on(table.platformModelCode, table.status),
    check("wash_workflows_code_check", sql`${table.workflowCode} ~ '^[A-Z0-9][A-Z0-9_-]{1,49}$'`),
    check("wash_workflows_status_check", sql`${table.status} in ('active', 'inactive')`),
  ],
);

export const washWorkflowVersionsTable = pgTable(
  "wash_workflow_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowId: uuid("workflow_id").notNull().references(() => washWorkflowsTable.id, { onDelete: "restrict" }),
    versionNo: integer("version_no").notNull(),
    versionName: text("version_name").notNull().default(""),
    status: text("status").notNull().default("draft"),
    totalTargetDurationSec: integer("total_target_duration_sec").notNull().default(0),
    changeNote: text("change_note").notNull().default(""),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    publishedBy: uuid("published_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("wash_workflow_versions_no_unique").on(table.workflowId, table.versionNo),
    uniqueIndex("wash_workflow_versions_one_draft").on(table.workflowId).where(sql`${table.status} = 'draft'`),
    uniqueIndex("wash_workflow_versions_one_published").on(table.workflowId).where(sql`${table.status} = 'published'`),
    check("wash_workflow_versions_no_check", sql`${table.versionNo} > 0`),
    check("wash_workflow_versions_status_check", sql`${table.status} in ('draft', 'published', 'retired')`),
    check("wash_workflow_versions_total_check", sql`${table.totalTargetDurationSec} >= 0`),
  ],
);

export const washWorkflowStagesTable = pgTable(
  "wash_workflow_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowVersionId: uuid("workflow_version_id").notNull()
      .references(() => washWorkflowVersionsTable.id, { onDelete: "cascade" }),
    stageId: uuid("stage_id").notNull().references(() => washStagesTable.id, { onDelete: "restrict" }),
    sequenceNo: integer("sequence_no").notNull(),
    stageCode: text("stage_code").notNull(),
    stageName: text("stage_name").notNull(),
    durationMode: text("duration_mode").notNull().default("FIXED"),
    targetDurationSec: integer("target_duration_sec").notNull().default(0),
    minDurationSec: integer("min_duration_sec").notNull().default(0),
    maxDurationSec: integer("max_duration_sec").notNull().default(600),
    countdownEnabled: boolean("countdown_enabled").notNull().default(true),
    autoStart: boolean("auto_start").notNull().default(false),
    autoComplete: boolean("auto_complete").notNull().default(false),
    autoAdvance: boolean("auto_advance").notNull().default(true),
    requiresConfirmation: boolean("requires_confirmation").notNull().default(false),
    confirmationBy: text("confirmation_by").notNull().default("any"),
    controlType: text("control_type").notNull(),
    deviceFunction: text("device_function"),
    warningBeforeSec: integer("warning_before_sec").notNull().default(0),
    timeoutAction: text("timeout_action").notNull().default("wait"),
    pauseAllowed: boolean("pause_allowed").notNull().default(false),
    overtimeLimitSec: integer("overtime_limit_sec"),
  },
  (table) => [
    uniqueIndex("wash_workflow_stages_sequence_unique").on(table.workflowVersionId, table.sequenceNo),
    check("wash_workflow_stages_sequence_check", sql`${table.sequenceNo} > 0`),
    check("wash_workflow_stages_mode_check", sql`${table.durationMode} in ('FIXED', 'RANGE', 'MANUAL')`),
    check(
      "wash_workflow_stages_duration_check",
      sql`0 <= ${table.minDurationSec} and ${table.minDurationSec} <= ${table.targetDurationSec} and ${table.targetDurationSec} <= ${table.maxDurationSec} and ${table.maxDurationSec} <= 3600`,
    ),
    check("wash_workflow_stages_control_check", controlCheck(table.controlType)),
    check("wash_workflow_stages_timeout_check", timeoutCheck(table.timeoutAction)),
    check("wash_workflow_stages_confirmation_check", sql`${table.confirmationBy} in ('customer', 'staff', 'any')`),
    check("wash_workflow_stages_warning_check", sql`${table.warningBeforeSec} >= 0`),
    check("wash_workflow_stages_overtime_check", sql`${table.overtimeLimitSec} is null or ${table.overtimeLimitSec} >= 0`),
  ],
);

export const washWorkflowAssignmentsTable = pgTable(
  "wash_workflow_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowId: uuid("workflow_id").notNull().references(() => washWorkflowsTable.id, { onDelete: "restrict" }),
    pinnedVersionId: uuid("pinned_version_id").references(() => washWorkflowVersionsTable.id, { onDelete: "restrict" }),
    scopeType: text("scope_type").notNull(),
    partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    isDefault: boolean("is_default").notNull().default(false),
    allowOverride: boolean("allow_override").notNull().default(false),
    maxAdjustmentPercent: numeric("max_adjustment_percent", { precision: 5, scale: 2 }).notNull().default("0"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    status: text("status").notNull().default("pending_approval"),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("wash_workflow_assignments_scope_idx").on(table.scopeType, table.partnerId, table.locationId, table.status),
    uniqueIndex("wash_workflow_assignments_platform_unique").on(table.workflowId)
      .where(sql`${table.scopeType} = 'PLATFORM' and ${table.status} <> 'inactive'`),
    uniqueIndex("wash_workflow_assignments_partner_unique").on(table.workflowId, table.partnerId)
      .where(sql`${table.scopeType} = 'PARTNER' and ${table.status} <> 'inactive'`),
    uniqueIndex("wash_workflow_assignments_site_unique").on(table.workflowId, table.locationId)
      .where(sql`${table.scopeType} = 'SITE' and ${table.status} <> 'inactive'`),
    check("wash_workflow_assignments_scope_type_check", sql`${table.scopeType} in ('PLATFORM', 'PARTNER', 'SITE')`),
    check(
      "wash_workflow_assignments_scope_check",
      sql`(${table.scopeType} = 'PLATFORM' and ${table.partnerId} is null and ${table.locationId} is null)
        or (${table.scopeType} = 'PARTNER' and ${table.partnerId} is not null and ${table.locationId} is null)
        or (${table.scopeType} = 'SITE' and ${table.locationId} is not null)`,
    ),
    check(
      "wash_workflow_assignments_percent_check",
      sql`${table.maxAdjustmentPercent} >= 0 and ${table.maxAdjustmentPercent} <= 100`,
    ),
    check(
      "wash_workflow_assignments_status_check",
      sql`${table.status} in ('pending_approval', 'active', 'inactive')`,
    ),
    check(
      "wash_workflow_assignments_dates_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} > ${table.effectiveFrom}`,
    ),
  ],
);

export const washStageDurationOverridesTable = pgTable(
  "wash_stage_duration_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id").notNull()
      .references(() => washWorkflowAssignmentsTable.id, { onDelete: "cascade" }),
    stageCode: text("stage_code").notNull(),
    targetDurationSec: integer("target_duration_sec").notNull(),
    reason: text("reason").notNull().default(""),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_stage_duration_overrides_unique").on(table.assignmentId, table.stageCode),
    check(
      "wash_stage_duration_overrides_duration_check",
      sql`${table.targetDurationSec} >= 0 and ${table.targetDurationSec} <= 3600`,
    ),
  ],
);

export const washSessionStepsTable = pgTable(
  "wash_session_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    machineSessionId: uuid("machine_session_id").notNull()
      .references(() => machineSessionsTable.id, { onDelete: "restrict" }),
    sequenceNo: integer("sequence_no").notNull(),
    stageCode: text("stage_code").notNull(),
    stageName: text("stage_name").notNull(),
    controlType: text("control_type").notNull(),
    deviceFunction: text("device_function"),
    targetDurationSec: integer("target_duration_sec").notNull(),
    minDurationSec: integer("min_duration_sec").notNull().default(0),
    warningBeforeSec: integer("warning_before_sec").notNull().default(0),
    timeoutAction: text("timeout_action").notNull(),
    autoComplete: boolean("auto_complete").notNull(),
    autoAdvance: boolean("auto_advance").notNull(),
    confirmationBy: text("confirmation_by").notNull(),
    pauseAllowed: boolean("pause_allowed").notNull(),
    overtimeLimitSec: integer("overtime_limit_sec"),
    status: text("status").notNull().default("pending"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    accumulatedPausedSec: integer("accumulated_paused_sec").notNull().default(0),
    extendedSec: integer("extended_sec").notNull().default(0),
    timeoutRecordedAt: timestamp("timeout_recorded_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    actualDurationSec: integer("actual_duration_sec"),
    overtimeSec: integer("overtime_sec"),
    completedBy: text("completed_by"),
    completionSource: text("completion_source"),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_session_steps_sequence_unique").on(table.machineSessionId, table.sequenceNo),
    index("wash_session_steps_stage_completed_idx").on(table.stageCode, table.completedAt),
    check(
      "wash_session_steps_status_check",
      sql`${table.status} in ('pending', 'running', 'paused', 'completed', 'skipped', 'timed_out', 'failed')`,
    ),
    check("wash_session_steps_control_check", controlCheck(table.controlType)),
    check("wash_session_steps_timeout_check", timeoutCheck(table.timeoutAction)),
    check(
      "wash_session_steps_source_check",
      sql`${table.completionSource} is null or ${table.completionSource} in ('timer', 'device', 'customer', 'staff', 'system')`,
    ),
    check(
      "wash_session_steps_durations_check",
      sql`${table.targetDurationSec} >= 0 and ${table.accumulatedPausedSec} >= 0 and ${table.extendedSec} >= 0`,
    ),
  ],
);

export const washStageTimerEventsTable = pgTable(
  "wash_stage_timer_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionStepId: uuid("session_step_id").notNull()
      .references(() => washSessionStepsTable.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    eventAt: timestamp("event_at", { withTimezone: true }).notNull().defaultNow(),
    remainingSeconds: integer("remaining_seconds"),
    source: text("source").notNull(),
    actorId: text("actor_id"),
    deviceEventKey: text("device_event_key"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("wash_stage_timer_events_step_idx").on(table.sessionStepId, table.eventAt),
    uniqueIndex("wash_stage_timer_events_device_key_unique").on(table.deviceEventKey)
      .where(sql`${table.deviceEventKey} is not null`),
    check(
      "wash_stage_timer_events_type_check",
      sql`${table.eventType} in ('start', 'pause', 'resume', 'warning', 'timeout', 'complete', 'skip', 'extend', 'override', 'fault')`,
    ),
  ],
);

export const washWorkflowChangeLogsTable = pgTable(
  "wash_workflow_change_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    before: jsonb("before").$type<Record<string, unknown> | null>(),
    after: jsonb("after").$type<Record<string, unknown> | null>(),
    actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("wash_workflow_change_logs_entity_idx").on(table.entityType, table.entityId, table.createdAt)],
);

export type WashStage = typeof washStagesTable.$inferSelect;
export type WashWorkflow = typeof washWorkflowsTable.$inferSelect;
export type WashWorkflowVersion = typeof washWorkflowVersionsTable.$inferSelect;
export type WashWorkflowStage = typeof washWorkflowStagesTable.$inferSelect;
export type WashWorkflowAssignment = typeof washWorkflowAssignmentsTable.$inferSelect;
export type WashSessionStep = typeof washSessionStepsTable.$inferSelect;
