import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { platformWashModelsTable } from "./platformMasters";

export const platformWashModelVersionsTable = pgTable(
  "platform_wash_model_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    modelCode: text("model_code").notNull().references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    approvalStatus: text("approval_status").notNull().default("draft"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    configurationSnapshot: jsonb("configuration_snapshot").$type<Record<string, unknown>>().notNull(),
    changeNote: text("change_note").notNull().default(""),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("platform_wash_model_versions_model_version_unique").on(table.modelCode, table.version),
    index("platform_wash_model_versions_model_status_idx").on(table.modelCode, table.approvalStatus, table.version),
    check("platform_wash_model_versions_version_check", sql`${table.version} > 0`),
    check(
      "platform_wash_model_versions_status_check",
      sql`${table.approvalStatus} in ('draft', 'submitted', 'approved', 'returned', 'superseded')`,
    ),
    check(
      "platform_wash_model_versions_effective_dates_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

export type PlatformWashModelVersion = typeof platformWashModelVersionsTable.$inferSelect;
