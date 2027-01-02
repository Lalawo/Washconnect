import { type AnyPgColumn, pgTable, text, serial, timestamp, integer, numeric, boolean, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { deviceModelsTable, deviceTypesTable } from "./masterCatalog";

/** What a controller says about itself. `safety` is missing for devices without safety inputs. */
export type DeviceLiveState = {
  connected: boolean;
  machineState: string | null;
  safety: { estop: boolean; interlockOk: boolean; vehicleInPosition?: boolean } | null;
  message: string;
  reportedAt: string;
};

/** What a kiosk or gateway last said about its copy of the configuration and the messages it still has to send. */
export type DeviceSyncState = {
  expectedVersion: string;
  /** Null for a program that does not report it yet. */
  appliedVersion: string | null;
  /** Since when the two differ, or null while they are equal. */
  behindSince: string | null;
  outboxPending: number;
  reportedAt: string;
};

export const devicesTable = pgTable("devices", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id").notNull(),
  boxId: integer("box_id"),
  deviceType: text("device_type").notNull(),
  iotTopic: text("iot_topic").notNull(),
  status: text("status").notNull().default("online"),
  lastOnline: timestamp("last_online", { withTimezone: true }),
  pressure: numeric("pressure", { precision: 6, scale: 2 }),
  temperature: numeric("temperature", { precision: 5, scale: 2 }),
  flowRate: numeric("flow_rate", { precision: 6, scale: 2 }),
  manufacturer: text("manufacturer").notNull().default(""),
  model: text("model").notNull().default(""),
  /** Catalog type of the device. Empty for devices registered with free text before the catalog existed. */
  deviceTypeCode: text("device_type_code").references(() => deviceTypesTable.code, { onDelete: "restrict" }),
  deviceModelCode: text("device_model_code").references(() => deviceModelsTable.code, { onDelete: "restrict" }),
  serialNumber: text("serial_number"),
  firmwareVersion: text("firmware_version").notNull().default(""),
  /** Version of the kiosk or gateway program, as last reported by the device itself. */
  softwareVersion: text("software_version").notNull().default(""),
  installedAt: timestamp("installed_at", { withTimezone: true }),
  /** The station gateway that speaks for this device. Empty for a device that signs in by itself. */
  gatewayDeviceId: integer("gateway_device_id").references((): AnyPgColumn => devicesTable.id, { onDelete: "restrict" }),
  /** True while the device that reports is a simulator. */
  simulated: boolean("simulated").notNull().default(false),
  /** Last state from the gateway; the command gate reads it. */
  liveState: jsonb("live_state").$type<DeviceLiveState>(),
  syncState: jsonb("sync_state").$type<DeviceSyncState>(),
  configuration: jsonb("configuration").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("devices_gateway_idx").on(table.gatewayDeviceId),
  index("devices_branch_status_idx").on(table.branchId, table.status),
  uniqueIndex("devices_serial_number_unique")
    .on(table.serialNumber)
    .where(sql`${table.serialNumber} IS NOT NULL`),
]);

export const deviceEventsTable = pgTable("device_events", {
  id: serial("id").primaryKey(),
  deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
  branchId: integer("branch_id").notNull(),
  eventType: text("event_type").notNull(),
  severity: text("severity").notNull().default("info"),
  message: text("message").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  source: text("source").notNull().default("system"),
  simulated: boolean("simulated").notNull().default(false),
  idempotencyKey: text("idempotency_key"),
  actorId: text("actor_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("device_events_device_created_idx").on(table.deviceId, table.createdAt),
  index("device_events_branch_created_idx").on(table.branchId, table.createdAt),
  uniqueIndex("device_events_idempotency_unique").on(table.idempotencyKey),
]);

export const deviceMaintenanceTable = pgTable("device_maintenance", {
  id: serial("id").primaryKey(),
  deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
  branchId: integer("branch_id").notNull(),
  maintenanceType: text("maintenance_type").notNull().default("preventive"),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  status: text("status").notNull().default("scheduled"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("device_maintenance_branch_status_idx").on(table.branchId, table.status),
  index("device_maintenance_scheduled_idx").on(table.scheduledAt),
]);

export const insertDeviceSchema = createInsertSchema(devicesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDevice = z.infer<typeof insertDeviceSchema>;
export type Device = typeof devicesTable.$inferSelect;
export type DeviceEvent = typeof deviceEventsTable.$inferSelect;
export type DeviceMaintenance = typeof deviceMaintenanceTable.$inferSelect;
