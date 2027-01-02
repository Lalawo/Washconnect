import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, type AnyPgColumn } from "drizzle-orm/pg-core";
import { vehicleTypesTable } from "./platformMasters";
import { vehicleTypeProfilesTable } from "./vehicleTypeProfiles";

/**
 * Standard catalogs of the platform. They hold kinds and models only: serial numbers, addresses and
 * credentials belong to the installed device. Entries are suspended, never deleted.
 */
const entryColumns = {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};
const entryChecks = (name: string, table: { code: AnyPgColumn; status: AnyPgColumn }) => [
  check(`${name}_code_check`, sql`${table.code} ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'`),
  check(`${name}_status_check`, sql`${table.status} in ('active', 'suspended')`),
];

export const communicationProtocolsTable = pgTable("communication_protocols", {
  ...entryColumns,
  transport: text("transport").notNull().default("ethernet"),
}, (table) => [
  ...entryChecks("communication_protocols", table),
  check("communication_protocols_transport_check", sql`${table.transport} in ('ethernet', 'serial')`),
]);

/** Device and machine categories share a table and never mix: kind tells them apart. */
export const equipmentCategoriesTable = pgTable("equipment_categories", {
  ...entryColumns,
  kind: text("kind").notNull(),
}, (table) => [
  ...entryChecks("equipment_categories", table),
  check("equipment_categories_kind_check", sql`${table.kind} in ('device', 'machine')`),
]);

export const equipmentManufacturersTable = pgTable("equipment_manufacturers", { ...entryColumns },
  (table) => entryChecks("equipment_manufacturers", table));

export const deviceTypesTable = pgTable("device_types", {
  ...entryColumns,
  categoryCode: text("category_code").notNull().references(() => equipmentCategoriesTable.code, { onDelete: "restrict" }),
}, (table) => [...entryChecks("device_types", table), index("device_types_category_idx").on(table.categoryCode)]);

export const deviceModelsTable = pgTable("device_models", {
  ...entryColumns,
  deviceTypeCode: text("device_type_code").notNull().references(() => deviceTypesTable.code, { onDelete: "restrict" }),
  manufacturerCode: text("manufacturer_code").notNull().references(() => equipmentManufacturersTable.code, { onDelete: "restrict" }),
  protocolCodes: text("protocol_codes").array().notNull().default([]),
}, (table) => [...entryChecks("device_models", table), index("device_models_type_idx").on(table.deviceTypeCode)]);

export const machineTypesTable = pgTable("machine_types", {
  ...entryColumns,
  categoryCode: text("category_code").notNull().references(() => equipmentCategoriesTable.code, { onDelete: "restrict" }),
  washModelCodes: text("wash_model_codes").array().notNull().default([]),
}, (table) => [...entryChecks("machine_types", table), index("machine_types_category_idx").on(table.categoryCode)]);

export const machineModelsTable = pgTable("machine_models", {
  ...entryColumns,
  machineTypeCode: text("machine_type_code").notNull().references(() => machineTypesTable.code, { onDelete: "restrict" }),
  manufacturerCode: text("manufacturer_code").notNull().references(() => equipmentManufacturersTable.code, { onDelete: "restrict" }),
  protocolCodes: text("protocol_codes").array().notNull().default([]),
}, (table) => [...entryChecks("machine_models", table), index("machine_models_type_idx").on(table.machineTypeCode)]);

export const vehicleBrandsTable = pgTable("vehicle_brands", { ...entryColumns },
  (table) => entryChecks("vehicle_brands", table));

export const vehicleModelsTable = pgTable("vehicle_models", {
  ...entryColumns,
  brandCode: text("brand_code").notNull().references(() => vehicleBrandsTable.code, { onDelete: "restrict" }),
  vehicleClassCode: text("vehicle_class_code").notNull().references(() => vehicleTypeProfilesTable.typeCode, { onDelete: "restrict" }),
}, (table) => [...entryChecks("vehicle_models", table), index("vehicle_models_brand_idx").on(table.brandCode)]);

/** What a camera or recognition engine calls a vehicle, and the vehicle type it stands for. The code is the engine's label in capitals. */
export const vehicleClassificationMappingsTable = pgTable("vehicle_classification_mappings", {
  ...entryColumns,
  vehicleTypeCode: text("vehicle_type_code").notNull().references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
  vehicleClassCode: text("vehicle_class_code").references(() => vehicleTypeProfilesTable.typeCode, { onDelete: "restrict" }),
}, (table) => entryChecks("vehicle_classification_mappings", table));
