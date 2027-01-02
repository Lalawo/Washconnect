import { sql } from "drizzle-orm";
import {
  boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { devicesTable } from "./devices";
import { locationBaysTable, locationLanesTable } from "./locationMaster";
import { communicationProtocolsTable, deviceTypesTable, machineModelsTable, machineTypesTable } from "./masterCatalog";
import { platformWashModelsTable, vehicleTypesTable } from "./platformMasters";
import { locationsTable } from "./tenancy";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date());

/**
 * What a station needs: one profile for the station itself and one for each wash model. A profile names kinds and
 * quantities only. An approved version is never edited: a change is a new version.
 */
export const resourceProfilesTable = pgTable("resource_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  version: integer("version").notNull().default(1),
  name: text("name").notNull(),
  scope: text("scope").notNull(),
  platformModelCode: text("platform_model_code").references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
  description: text("description").notNull().default(""),
  status: text("status").notNull().default("draft"),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("resource_profiles_code_version_unique").on(table.code, table.version),
  uniqueIndex("resource_profiles_model_approved_unique").on(table.platformModelCode).where(sql`${table.status} = 'approved' and ${table.scope} = 'wash_model'`),
  uniqueIndex("resource_profiles_station_approved_unique").on(table.scope).where(sql`${table.status} = 'approved' and ${table.scope} = 'station'`),
  check("resource_profiles_code_check", sql`${table.code} ~ '^[A-Z0-9][A-Z0-9_-]{1,49}$'`),
  check("resource_profiles_scope_check", sql`(${table.scope} = 'station' and ${table.platformModelCode} is null) or (${table.scope} = 'wash_model' and ${table.platformModelCode} is not null)`),
  check("resource_profiles_status_check", sql`${table.status} in ('draft', 'approved', 'retired')`),
  check("resource_profiles_version_check", sql`${table.version} > 0`),
]);

export const resourceProfileItemsTable = pgTable("resource_profile_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id").notNull().references(() => resourceProfilesTable.id, { onDelete: "cascade" }),
  itemKey: text("item_key").notNull(),
  /** station stands for the site itself and only carries device requirements. */
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  /** A machine belongs to the bay item with this key. */
  parentKey: text("parent_key"),
  vehicleTypeCode: text("vehicle_type_code").references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
  bayType: text("bay_type"),
  laneDirection: text("lane_direction"),
  machineTypeCode: text("machine_type_code").references(() => machineTypesTable.code, { onDelete: "restrict" }),
  /** For each unit of the wash model the station confirms, or once for the station profile. */
  quantity: integer("quantity").notNull().default(1),
  capacity: integer("capacity").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
}, (table) => [
  uniqueIndex("resource_profile_items_key_unique").on(table.profileId, table.itemKey),
  check("resource_profile_items_kind_check", sql`${table.kind} in ('station', 'lane', 'bay', 'machine')`),
  check("resource_profile_items_shape_check", sql`(${table.kind} <> 'bay' or ${table.bayType} is not null) and (${table.kind} <> 'machine' or ${table.parentKey} is not null)`),
  check("resource_profile_items_lane_check", sql`${table.laneDirection} is null or ${table.laneDirection} in ('entry', 'exit', 'both')`),
  check("resource_profile_items_quantity_check", sql`${table.quantity} between 1 and 20 and ${table.capacity} between 1 and 50`),
]);

export const resourceDeviceRequirementsTable = pgTable("resource_device_requirements", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileItemId: uuid("profile_item_id").notNull().references(() => resourceProfileItemsTable.id, { onDelete: "cascade" }),
  requirementKey: text("requirement_key").notNull(),
  name: text("name").notNull(),
  deviceTypeCode: text("device_type_code").notNull().references(() => deviceTypesTable.code, { onDelete: "restrict" }),
  role: text("role").notNull().default("general"),
  quantity: integer("quantity").notNull().default(1),
  /** The person who creates the station may change the quantity, for example the number of kiosks. */
  adjustable: boolean("adjustable").notNull().default(false),
  /** The station cannot be ready without it. */
  required: boolean("required").notNull().default(true),
  safetyCritical: boolean("safety_critical").notNull().default(false),
  /** Empty means any protocol, model or capability. */
  protocolCodes: text("protocol_codes").array().notNull().default([]),
  deviceModelCodes: text("device_model_codes").array().notNull().default([]),
  capabilities: text("capabilities").array().notNull().default([]),
  notes: text("notes").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
}, (table) => [
  uniqueIndex("resource_device_requirements_key_unique").on(table.profileItemId, table.requirementKey),
  check("resource_device_requirements_role_check", sql`${table.role} in ('general', 'gateway', 'anpr', 'overview', 'controller', 'safety', 'kiosk', 'payment', 'display')`),
  check("resource_device_requirements_quantity_check", sql`${table.quantity} between 0 and 50`),
]);

export type ResourceGenerationInput = {
  operatingModel: string;
  vehicleTypeCodes: string[];
  units: Array<{ modelCode: string; quantity: number }>;
  deviceQuantities: Array<{ requirementKey: string; quantity: number }>;
};

export type ResourceDiffItem = {
  change: "added" | "removed" | "modified";
  itemKey: string; kind: string; name: string; resourceCode: string | null;
  fields: string[]; inUse: string | null;
};

export const stationResourceChangeRequestsTable = pgTable("station_resource_change_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
  baseVersion: integer("base_version").notNull(),
  input: jsonb("input").$type<ResourceGenerationInput>().notNull(),
  diff: jsonb("diff").$type<ResourceDiffItem[]>().notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("submitted"),
  requestedBy: uuid("requested_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  reviewedBy: uuid("reviewed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  reviewNote: text("review_note").notNull().default(""),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("station_resource_change_requests_open_unique").on(table.locationId).where(sql`${table.status} = 'submitted'`),
  index("station_resource_change_requests_status_idx").on(table.status, table.createdAt),
  check("station_resource_change_requests_status_check", sql`${table.status} in ('submitted', 'applied', 'rejected', 'cancelled')`),
]);

/** One run of the generator. Version 1 creates the station's resources, later ones come from approved change requests. */
export const stationResourceGenerationsTable = pgTable("station_resource_generations", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
  version: integer("version").notNull(),
  requestKey: text("request_key").notNull().unique(),
  input: jsonb("input").$type<ResourceGenerationInput>().notNull(),
  profileVersions: jsonb("profile_versions").$type<Array<{ id: string; code: string; version: number }>>().notNull(),
  changeRequestId: uuid("change_request_id").references(() => stationResourceChangeRequestsTable.id, { onDelete: "restrict" }),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex("station_resource_generations_version_unique").on(table.locationId, table.version),
]);

export const washMachinesTable = pgTable("wash_machines", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
  machineCode: text("machine_code").notNull(),
  machineName: text("machine_name").notNull(),
  machineTypeCode: text("machine_type_code").references(() => machineTypesTable.code, { onDelete: "restrict" }),
  machineModelCode: text("machine_model_code").references(() => machineModelsTable.code, { onDelete: "restrict" }),
  serialNumber: text("serial_number"),
  bayId: uuid("bay_id").references(() => locationBaysTable.id, { onDelete: "restrict" }),
  controllerDeviceId: integer("controller_device_id").references(() => devicesTable.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("pending_installation"),
  installedAt: timestamp("installed_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("wash_machines_location_code_unique").on(table.locationId, table.machineCode),
  uniqueIndex("wash_machines_serial_unique").on(table.serialNumber).where(sql`${table.serialNumber} is not null`),
  index("wash_machines_bay_idx").on(table.bayId),
  check("wash_machines_status_check", sql`${table.status} in ('pending_installation', 'ready', 'maintenance', 'retired')`),
]);

/** Every generated lane, bay, machine and device requirement of a station, with the values it was generated from. */
export const stationResourceItemsTable = pgTable("station_resource_generation_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
  generationId: uuid("generation_id").notNull().references(() => stationResourceGenerationsTable.id, { onDelete: "restrict" }),
  /** Stable place in the plan, such as 4W-TW/1/BAY/1. The same plan always gives the same keys. */
  itemKey: text("item_key").notNull(),
  parentId: uuid("parent_id"),
  kind: text("kind").notNull(),
  resourceCode: text("resource_code").notNull(),
  name: text("name").notNull(),
  platformModelCode: text("platform_model_code").references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
  vehicleTypeCodes: text("vehicle_type_codes").array().notNull().default([]),
  bayType: text("bay_type"),
  laneDirection: text("lane_direction"),
  capacity: integer("capacity").notNull().default(1),
  machineTypeCode: text("machine_type_code").references(() => machineTypesTable.code, { onDelete: "restrict" }),
  deviceTypeCode: text("device_type_code").references(() => deviceTypesTable.code, { onDelete: "restrict" }),
  role: text("role"),
  required: boolean("required").notNull().default(true),
  safetyCritical: boolean("safety_critical").notNull().default(false),
  protocolCodes: text("protocol_codes").array().notNull().default([]),
  deviceModelCodes: text("device_model_codes").array().notNull().default([]),
  capabilities: text("capabilities").array().notNull().default([]),
  laneId: uuid("lane_id").references(() => locationLanesTable.id, { onDelete: "restrict" }),
  bayId: uuid("bay_id").references(() => locationBaysTable.id, { onDelete: "restrict" }),
  machineId: uuid("machine_id").references(() => washMachinesTable.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("active"),
  removedInGenerationId: uuid("removed_in_generation_id").references(() => stationResourceGenerationsTable.id, { onDelete: "restrict" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("station_resource_generation_items_key_unique").on(table.locationId, table.itemKey).where(sql`${table.status} = 'active'`),
  uniqueIndex("station_resource_generation_items_code_unique").on(table.locationId, table.resourceCode),
  index("station_resource_generation_items_parent_idx").on(table.parentId),
  foreignKey({ columns: [table.parentId], foreignColumns: [table.id], name: "station_resource_generation_items_parent_fk" }).onDelete("restrict"),
  check("station_resource_generation_items_kind_check", sql`${table.kind} in ('lane', 'bay', 'machine', 'device')`),
  check("station_resource_generation_items_device_check", sql`${table.kind} <> 'device' or ${table.deviceTypeCode} is not null`),
  check("station_resource_generation_items_status_check", sql`${table.status} in ('active', 'removed')`),
]);

/** The physical device that fulfils a requirement. A replaced device stays in the history. */
export const deviceRequirementAssignmentsTable = pgTable("device_requirement_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id").notNull().references(() => stationResourceItemsTable.id, { onDelete: "restrict" }),
  deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("active"),
  pairedBy: uuid("paired_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  pairedAt: timestamp("paired_at", { withTimezone: true }).notNull().defaultNow(),
  endedBy: uuid("ended_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  endReason: text("end_reason").notNull().default(""),
}, (table) => [
  uniqueIndex("device_requirement_assignments_item_unique").on(table.itemId).where(sql`${table.status} = 'active'`),
  uniqueIndex("device_requirement_assignments_device_unique").on(table.deviceId).where(sql`${table.status} = 'active'`),
  check("device_requirement_assignments_status_check", sql`${table.status} in ('active', 'ended')`),
]);

/** How the gateway on site reaches a device. The password is encrypted and never leaves the API in an ordinary response. */
export const deviceConnectionProfilesTable = pgTable("device_connection_profiles", {
  deviceId: integer("device_id").primaryKey().references(() => devicesTable.id, { onDelete: "restrict" }),
  protocolCode: text("protocol_code").notNull().references(() => communicationProtocolsTable.code, { onDelete: "restrict" }),
  host: text("host").notNull().default(""),
  port: integer("port"),
  path: text("path").notNull().default(""),
  username: text("username").notNull().default(""),
  secretCiphertext: text("secret_ciphertext"),
  capabilities: text("capabilities").array().notNull().default([]),
  updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [check("device_connection_profiles_port_check", sql`${table.port} is null or ${table.port} between 1 and 65535`)]);

/** Evidence that a device answered. Only the server or a signed-in device writes here, never a person. */
export const deviceConnectionTestsTable = pgTable("device_connection_tests", {
  id: uuid("id").primaryKey().defaultRandom(),
  deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
  source: text("source").notNull(),
  passed: boolean("passed").notNull(),
  /** True for the simulator. Such a result never makes a station ready. */
  simulated: boolean("simulated").notNull().default(false),
  safetyOk: boolean("safety_ok"),
  latencyMs: integer("latency_ms"),
  message: text("message").notNull().default(""),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  requestedBy: uuid("requested_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  reportedByDeviceId: integer("reported_by_device_id").references(() => devicesTable.id, { onDelete: "restrict" }),
  createdAt: createdAt(),
}, (table) => [
  index("device_connection_tests_device_idx").on(table.deviceId, table.createdAt),
  check("device_connection_tests_source_check", sql`${table.source} in ('server', 'gateway', 'simulator')`),
]);

export type ResourceCheck = { code: string; title: string; passed: boolean; mandatory: boolean; detail: string };

export const resourceValidationRecordsTable = pgTable("resource_validation_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
  generationId: uuid("generation_id").notNull().references(() => stationResourceGenerationsTable.id, { onDelete: "restrict" }),
  passed: boolean("passed").notNull(),
  checks: jsonb("checks").$type<ResourceCheck[]>().notNull(),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (table) => [index("resource_validation_records_location_idx").on(table.locationId, table.createdAt)]);

export type ResourceProfile = typeof resourceProfilesTable.$inferSelect;
export type ResourceProfileItem = typeof resourceProfileItemsTable.$inferSelect;
export type ResourceDeviceRequirement = typeof resourceDeviceRequirementsTable.$inferSelect;
export type StationResourceItem = typeof stationResourceItemsTable.$inferSelect;
export type WashMachine = typeof washMachinesTable.$inferSelect;
