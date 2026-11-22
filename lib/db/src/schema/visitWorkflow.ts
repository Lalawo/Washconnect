import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import { locationsTable } from "./tenancy";
import { washVisitsTable } from "./washVisits";

export type QualityChecklistItem = {
  code: string;
  label: string;
  passed: boolean;
  note?: string;
};

export const washVisitStatusHistoriesTable = pgTable(
  "wash_visit_status_histories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: integer("visit_id").notNull(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    previousStatus: text("previous_status"),
    nextStatus: text("next_status").notNull(),
    action: text("action").notNull(),
    reason: text("reason").notNull().default(""),
    actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("wash_visit_status_histories_location_created_idx").on(table.locationId, table.createdAt),
    index("wash_visit_status_histories_visit_created_idx").on(table.visitId, table.createdAt),
    foreignKey({
      columns: [table.visitId, table.locationId],
      foreignColumns: [washVisitsTable.id, washVisitsTable.locationId],
      name: "wash_visit_status_histories_visit_location_fk",
    }).onDelete("restrict"),
    check(
      "wash_visit_status_histories_next_status_check",
      sql`${table.nextStatus} in ('waiting', 'assigned', 'washing', 'quality', 'ready', 'handed', 'exited')`,
    ),
    check(
      "wash_visit_status_histories_previous_status_check",
      sql`${table.previousStatus} is null or ${table.previousStatus} in ('waiting', 'assigned', 'washing', 'quality', 'ready', 'handed', 'exited')`,
    ),
  ],
);

export const visitQualityChecksTable = pgTable(
  "visit_quality_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: integer("visit_id").notNull(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    attemptNumber: integer("attempt_number").notNull(),
    result: text("result").notNull(),
    checklist: jsonb("checklist").$type<QualityChecklistItem[]>().notNull().default(sql`'[]'::jsonb`),
    notes: text("notes").notNull().default(""),
    reason: text("reason").notNull().default(""),
    actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("visit_quality_checks_visit_attempt_unique").on(table.visitId, table.attemptNumber),
    uniqueIndex("visit_quality_checks_id_visit_location_unique")
      .on(table.id, table.visitId, table.locationId),
    index("visit_quality_checks_location_result_created_idx")
      .on(table.locationId, table.result, table.createdAt),
    foreignKey({
      columns: [table.visitId, table.locationId],
      foreignColumns: [washVisitsTable.id, washVisitsTable.locationId],
      name: "visit_quality_checks_visit_location_fk",
    }).onDelete("restrict"),
    check("visit_quality_checks_result_check", sql`${table.result} in ('pass', 'fail')`),
    check("visit_quality_checks_attempt_check", sql`${table.attemptNumber} > 0`),
    check(
      "visit_quality_checks_fail_reason_check",
      sql`${table.result} <> 'fail' or length(trim(${table.reason})) > 0`,
    ),
  ],
);

export const visitReworksTable = pgTable(
  "visit_reworks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: integer("visit_id").notNull(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    qualityCheckId: uuid("quality_check_id").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("open"),
    requestedBy: uuid("requested_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    completedBy: uuid("completed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("visit_reworks_quality_check_unique").on(table.qualityCheckId),
    index("visit_reworks_location_status_created_idx").on(table.locationId, table.status, table.createdAt),
    uniqueIndex("visit_reworks_active_visit_unique")
      .on(table.visitId)
      .where(sql`${table.status} in ('open', 'in_progress')`),
    foreignKey({
      columns: [table.visitId, table.locationId],
      foreignColumns: [washVisitsTable.id, washVisitsTable.locationId],
      name: "visit_reworks_visit_location_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.qualityCheckId, table.visitId, table.locationId],
      foreignColumns: [visitQualityChecksTable.id, visitQualityChecksTable.visitId, visitQualityChecksTable.locationId],
      name: "visit_reworks_quality_visit_location_fk",
    }).onDelete("restrict"),
    check("visit_reworks_reason_check", sql`length(trim(${table.reason})) > 0`),
    check(
      "visit_reworks_status_check",
      sql`${table.status} in ('open', 'in_progress', 'completed', 'cancelled')`,
    ),
    check(
      "visit_reworks_completion_check",
      sql`(${table.status} in ('open', 'in_progress') and ${table.completedAt} is null) or (${table.status} in ('completed', 'cancelled') and ${table.completedAt} is not null)`,
    ),
  ],
);

export const visitHandoversTable = pgTable(
  "visit_handovers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: integer("visit_id").notNull().unique(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    recipientName: text("recipient_name").notNull(),
    relationship: text("relationship").notNull().default("customer"),
    notes: text("notes").notNull().default(""),
    confirmedBy: uuid("confirmed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("visit_handovers_location_confirmed_idx").on(table.locationId, table.confirmedAt),
    foreignKey({
      columns: [table.visitId, table.locationId],
      foreignColumns: [washVisitsTable.id, washVisitsTable.locationId],
      name: "visit_handovers_visit_location_fk",
    }).onDelete("restrict"),
    check("visit_handovers_recipient_name_check", sql`length(trim(${table.recipientName})) > 0`),
  ],
);

export const visitExitValidationsTable = pgTable(
  "visit_exit_validations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: integer("visit_id").notNull().unique(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    result: text("result").notNull(),
    checkedPlate: text("checked_plate").notNull(),
    keysReturned: boolean("keys_returned").notNull(),
    blockers: jsonb("blockers").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    overrideReason: text("override_reason"),
    validatedBy: uuid("validated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    validatedAt: timestamp("validated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("visit_exit_validations_location_validated_idx").on(table.locationId, table.validatedAt),
    foreignKey({
      columns: [table.visitId, table.locationId],
      foreignColumns: [washVisitsTable.id, washVisitsTable.locationId],
      name: "visit_exit_validations_visit_location_fk",
    }).onDelete("restrict"),
    check("visit_exit_validations_result_check", sql`${table.result} in ('released', 'overridden')`),
    check("visit_exit_validations_plate_check", sql`length(trim(${table.checkedPlate})) between 2 and 20`),
    check(
      "visit_exit_validations_override_reason_check",
      sql`${table.result} <> 'overridden' or length(trim(coalesce(${table.overrideReason}, ''))) > 0`,
    ),
    check(
      "visit_exit_validations_release_check",
      sql`${table.result} <> 'released' or jsonb_array_length(${table.blockers}) = 0`,
    ),
  ],
);

export const insertVisitQualityCheckSchema = createInsertSchema(visitQualityChecksTable).omit({
  id: true,
  createdAt: true,
});
export type InsertVisitQualityCheck = z.infer<typeof insertVisitQualityCheckSchema>;
export type WashVisitStatusHistory = typeof washVisitStatusHistoriesTable.$inferSelect;
export type VisitQualityCheck = typeof visitQualityChecksTable.$inferSelect;
export type VisitRework = typeof visitReworksTable.$inferSelect;
export type VisitHandover = typeof visitHandoversTable.$inferSelect;
export type VisitExitValidation = typeof visitExitValidationsTable.$inferSelect;
