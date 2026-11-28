import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { vehicleTypesTable } from "./platformMasters";

export const vehicleTypeProfilesTable = pgTable(
  "vehicle_type_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    typeCode: text("type_code").notNull().unique(),
    typeName: text("type_name").notNull(),
    vehicleClass: text("vehicle_class").notNull(),
    washTypeCode: text("wash_type_code").notNull()
      .references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    bodyStyle: text("body_style").notNull(),
    description: text("description").notNull().default(""),
    seatCountMin: integer("seat_count_min"),
    seatCountMax: integer("seat_count_max"),
    lengthMm: integer("length_mm"),
    widthMm: integer("width_mm"),
    heightMm: integer("height_mm"),
    maxPayloadKg: integer("max_payload_kg"),
    maxGrossWeightKg: integer("max_gross_weight_kg"),
    supportedWashModels: text("supported_wash_models").array().notNull().default([]),
    requiresManualInspection: boolean("requires_manual_inspection").notNull().default(false),
    oversized: boolean("oversized").notNull().default(false),
    handlingNotes: text("handling_notes").notNull().default(""),
    status: text("status").notNull().default("active"),
    effectiveFrom: date("effective_from", { mode: "string" }),
    effectiveTo: date("effective_to", { mode: "string" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("vehicle_type_profiles_class_status_idx").on(table.vehicleClass, table.status, table.sortOrder),
    check("vehicle_type_profiles_class_check", sql`${table.vehicleClass} in ('motorcycle', 'car', 'commercial')`),
    check("vehicle_type_profiles_body_style_check", sql`${table.bodyStyle} in (
      'standard_motorcycle', 'scooter', 'sport_motorcycle', 'sedan', 'hatchback', 'coupe',
      'suv', 'mpv', 'pickup', 'van', 'light_truck', 'heavy_truck', 'bus', 'other'
    )`),
    check("vehicle_type_profiles_class_mapping_check", sql`
      (${table.vehicleClass} = 'motorcycle' and ${table.washTypeCode} = 'MOTORCYCLE') or
      (${table.vehicleClass} in ('car', 'commercial') and ${table.washTypeCode} = 'CAR')
    `),
    check("vehicle_type_profiles_seat_check", sql`
      (${table.seatCountMin} is null or ${table.seatCountMin} >= 1) and
      (${table.seatCountMax} is null or ${table.seatCountMax} >= 1) and
      (${table.seatCountMin} is null or ${table.seatCountMax} is null or ${table.seatCountMax} >= ${table.seatCountMin})
    `),
    check("vehicle_type_profiles_dimensions_check", sql`
      (${table.lengthMm} is null or ${table.lengthMm} > 0) and
      (${table.widthMm} is null or ${table.widthMm} > 0) and
      (${table.heightMm} is null or ${table.heightMm} > 0) and
      (${table.maxPayloadKg} is null or ${table.maxPayloadKg} > 0) and
      (${table.maxGrossWeightKg} is null or ${table.maxGrossWeightKg} > 0)
    `),
    check("vehicle_type_profiles_wash_models_check", sql`${table.supportedWashModels} <@ ARRAY['SELF_WASH', 'AUTOMATIC_WASH']::text[]`),
    check("vehicle_type_profiles_status_check", sql`${table.status} in ('active', 'suspended')`),
    check("vehicle_type_profiles_effective_dates_check", sql`
      ${table.effectiveTo} is null or ${table.effectiveFrom} is null or ${table.effectiveTo} >= ${table.effectiveFrom}
    `),
    check("vehicle_type_profiles_sort_order_check", sql`${table.sortOrder} >= 0`),
  ],
);

export const insertVehicleTypeProfileSchema = createInsertSchema(vehicleTypeProfilesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertVehicleTypeProfile = z.infer<typeof insertVehicleTypeProfileSchema>;
export type VehicleTypeProfile = typeof vehicleTypeProfilesTable.$inferSelect;
