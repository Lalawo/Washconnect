import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import { devicesTable } from "./devices";
import { locationsTable } from "./tenancy";
import { platformWashModelsTable } from "./platformMasters";

export const washModelsTable = pgTable(
  "wash_models",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    modelCode: text("model_code").notNull().unique(),
    platformModelCode: text("platform_model_code")
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    modelName: text("model_name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("wash_models_platform_code_idx").on(table.platformModelCode),
    check("wash_models_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const locationWashModelsTable = pgTable(
  "location_wash_models",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    washModelId: uuid("wash_model_id").notNull().references(() => washModelsTable.id, { onDelete: "restrict" }),
    platformModelCode: text("platform_model_code").references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    enabled: boolean("enabled").notNull().default(true),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("active"),
    assignmentStatus: text("assignment_status").notNull().default("active"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    revisionNumber: integer("revision_number").notNull().default(1),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("location_wash_models_effective_unique").on(
      table.locationId,
      table.washModelId,
      table.effectiveFrom,
    ),
    index("location_wash_models_lookup_idx").on(table.locationId, table.status, table.enabled),
    uniqueIndex("location_wash_models_platform_effective_unique")
      .on(table.locationId, table.platformModelCode, table.effectiveFrom)
      .where(sql`${table.platformModelCode} is not null`),
    check(
      "location_wash_models_effective_dates_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check("location_wash_models_status_check", sql`${table.status} in ('active', 'suspended')`),
    check(
      "location_wash_models_assignment_status_check",
      sql`${table.assignmentStatus} in ('draft', 'submitted', 'under_review', 'needs_revision', 'approved', 'active', 'suspended', 'rejected', 'retired')`,
    ),
    check("location_wash_models_revision_check", sql`${table.revisionNumber} > 0`),
  ],
);

export const locationOperatingHoursTable = pgTable(
  "location_operating_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    dayOfWeek: integer("day_of_week").notNull(),
    opensAt: time("opens_at"),
    closesAt: time("closes_at"),
    isClosed: boolean("is_closed").notNull().default(false),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("location_operating_hours_effective_unique").on(
      table.locationId,
      table.dayOfWeek,
      table.effectiveFrom,
    ),
    index("location_operating_hours_lookup_idx").on(table.locationId, table.status, table.dayOfWeek),
    check(
      "location_operating_hours_day_check",
      sql`${table.dayOfWeek} between 0 and 6`,
    ),
    check(
      "location_operating_hours_time_check",
      sql`(${table.isClosed} = true and ${table.opensAt} is null and ${table.closesAt} is null) or (${table.isClosed} = false and ${table.opensAt} is not null and ${table.closesAt} is not null and ${table.opensAt} <> ${table.closesAt})`,
    ),
    check(
      "location_operating_hours_effective_dates_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check("location_operating_hours_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const locationZonesTable = pgTable(
  "location_zones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    zoneCode: text("zone_code").notNull(),
    zoneName: text("zone_name").notNull(),
    zoneType: text("zone_type").notNull().default("general"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("location_zones_location_code_unique").on(table.locationId, table.zoneCode),
    uniqueIndex("location_zones_id_location_unique").on(table.id, table.locationId),
    index("location_zones_location_status_idx").on(table.locationId, table.status),
    check("location_zones_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const locationLanesTable = pgTable(
  "location_lanes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    laneCode: text("lane_code").notNull(),
    laneName: text("lane_name").notNull(),
    direction: text("direction").notNull().default("both"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("location_lanes_location_code_unique").on(table.locationId, table.laneCode),
    uniqueIndex("location_lanes_id_location_unique").on(table.id, table.locationId),
    index("location_lanes_location_status_idx").on(table.locationId, table.status),
    check("location_lanes_direction_check", sql`${table.direction} in ('entry', 'exit', 'both')`),
    check("location_lanes_status_check", sql`${table.status} in ('active', 'suspended', 'maintenance')`),
  ],
);

export const locationBaysTable = pgTable(
  "location_bays",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    zoneId: uuid("zone_id").notNull(),
    bayCode: text("bay_code").notNull(),
    bayName: text("bay_name").notNull(),
    bayType: text("bay_type").notNull(),
    washModelId: uuid("wash_model_id").references(() => washModelsTable.id, { onDelete: "restrict" }),
    machineId: integer("machine_id").references(() => devicesTable.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("location_bays_location_code_unique").on(table.locationId, table.bayCode),
    index("location_bays_location_status_idx").on(table.locationId, table.status),
    index("location_bays_zone_idx").on(table.zoneId, table.status),
    foreignKey({
      columns: [table.zoneId, table.locationId],
      foreignColumns: [locationZonesTable.id, locationZonesTable.locationId],
      name: "location_bays_zone_location_fk",
    }).onDelete("restrict"),
    check(
      "location_bays_type_check",
      sql`${table.bayType} in ('MANUAL_BAY', 'SELF_SERVICE_BAY', 'AUTOMATIC_BAY', 'WAITING_BAY', 'DETAILING_BAY')`,
    ),
    check("location_bays_status_check", sql`${table.status} in ('active', 'suspended', 'maintenance')`),
  ],
);

export const locationStatusHistoriesTable = pgTable(
  "location_status_histories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    previousStatus: text("previous_status"),
    nextStatus: text("next_status").notNull(),
    reason: text("reason").notNull().default(""),
    changedBy: uuid("changed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("location_status_histories_location_created_idx").on(table.locationId, table.createdAt),
    check(
      "location_status_histories_status_check",
      sql`${table.nextStatus} in ('unassigned', 'active', 'suspended', 'maintenance')`,
    ),
  ],
);

export const insertWashModelSchema = createInsertSchema(washModelsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertLocationWashModelSchema = createInsertSchema(locationWashModelsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertLocationOperatingHoursSchema = createInsertSchema(locationOperatingHoursTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertLocationZoneSchema = createInsertSchema(locationZonesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertLocationLaneSchema = createInsertSchema(locationLanesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertLocationBaySchema = createInsertSchema(locationBaysTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertWashModel = z.infer<typeof insertWashModelSchema>;
export type InsertLocationWashModel = z.infer<typeof insertLocationWashModelSchema>;
export type InsertLocationOperatingHours = z.infer<typeof insertLocationOperatingHoursSchema>;
export type InsertLocationZone = z.infer<typeof insertLocationZoneSchema>;
export type InsertLocationLane = z.infer<typeof insertLocationLaneSchema>;
export type InsertLocationBay = z.infer<typeof insertLocationBaySchema>;
export type WashModel = typeof washModelsTable.$inferSelect;
export type LocationWashModel = typeof locationWashModelsTable.$inferSelect;
export type LocationOperatingHours = typeof locationOperatingHoursTable.$inferSelect;
export type LocationZone = typeof locationZonesTable.$inferSelect;
export type LocationLane = typeof locationLanesTable.$inferSelect;
export type LocationBay = typeof locationBaysTable.$inferSelect;
export type LocationStatusHistory = typeof locationStatusHistoriesTable.$inferSelect;
