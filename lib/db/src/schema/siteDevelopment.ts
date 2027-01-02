import { sql } from "drizzle-orm";
import {
  boolean,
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
import { locationsTable, partnersTable } from "./tenancy";
import { franchiseLocationProposalsTable } from "./franchise";

export const siteDevelopmentTasksTable = pgTable(
  "site_development_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    proposalId: uuid("proposal_id").references(() => franchiseLocationProposalsTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    taskType: text("task_type").notNull(),
    code: text("code").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("not_started"),
    priority: text("priority").notNull().default("normal"),
    required: boolean("required").notNull().default(true),
    assignedToName: text("assigned_to_name").notNull().default(""),
    dueDate: date("due_date", { mode: "string" }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completionNote: text("completion_note").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("site_development_tasks_partner_status_due_idx").on(table.partnerId, table.status, table.dueDate),
    index("site_development_tasks_location_type_idx").on(table.locationId, table.taskType, table.sortOrder),
    index("site_development_tasks_proposal_type_idx").on(table.proposalId, table.taskType, table.sortOrder),
    uniqueIndex("site_development_tasks_location_code_unique")
      .on(table.locationId, table.taskType, table.code)
      .where(sql`${table.locationId} is not null`),
    uniqueIndex("site_development_tasks_proposal_code_unique")
      .on(table.proposalId, table.taskType, table.code)
      .where(sql`${table.proposalId} is not null`),
    check(
      "site_development_tasks_target_check",
      sql`${table.proposalId} is not null or ${table.locationId} is not null`,
    ),
    check(
      "site_development_tasks_type_check",
      sql`${table.taskType} in ('development', 'launch_checklist', 'installation')`,
    ),
    check(
      "site_development_tasks_status_check",
      sql`${table.status} in ('not_started', 'in_progress', 'blocked', 'completed', 'cancelled')`,
    ),
    check(
      "site_development_tasks_priority_check",
      sql`${table.priority} in ('low', 'normal', 'high', 'urgent')`,
    ),
    check("site_development_tasks_sort_order_check", sql`${table.sortOrder} >= 0`),
  ],
);

export const siteDevelopmentTaskEventsTable = pgTable(
  "site_development_task_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id").notNull().references(() => siteDevelopmentTasksTable.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    beforeData: jsonb("before_data").$type<Record<string, unknown> | null>(),
    afterData: jsonb("after_data").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("site_development_task_events_task_created_idx").on(table.taskId, table.createdAt),
  ],
);

export type SiteDevelopmentTask = typeof siteDevelopmentTasksTable.$inferSelect;
export type SiteDevelopmentTaskEvent = typeof siteDevelopmentTaskEventsTable.$inferSelect;
