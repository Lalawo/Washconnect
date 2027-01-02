import { sql } from "drizzle-orm";
import { boolean, check, date, integer, jsonb, pgTable, text, timestamp, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";

export const partnerTypesTable = pgTable(
  "partner_types",
  {
    typeCode: text("type_code").primaryKey(),
    typeName: text("type_name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "partner_types_code_check",
      sql`${table.typeCode} in ('COMPANY_OWNED', 'FRANCHISE', 'MANAGED_OPERATOR')`,
    ),
    check("partner_types_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const vehicleTypesTable = pgTable(
  "vehicle_types",
  {
    typeCode: text("type_code").primaryKey(),
    /** Short code of the platform standard, such as 2W. The type code stays as it is because orders and stations use it. */
    standardCode: text("standard_code").unique(),
    categoryName: text("category_name").notNull().default(""),
    typeName: text("type_name").notNull(),
    description: text("description").notNull().default(""),
    /** The vehicle group that check-in, prices and bays know. */
    operationalClass: text("operational_class").notNull().default("commercial"),
    sortOrder: integer("sort_order").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("vehicle_types_code_check", sql`${table.typeCode} ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'`),
    check("vehicle_types_operational_class_check", sql`${table.operationalClass} in ('motorcycle', 'car', 'commercial')`),
    check("vehicle_types_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const platformWashModelsTable = pgTable(
  "platform_wash_models",
  {
    modelCode: text("model_code").primaryKey(),
    modelName: text("model_name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("wash"),
    icon: text("icon").notNull().default("Droplets"),
    operatingMethod: text("operating_method").notNull().default(""),
    /** Who runs the wash. Kiosks, queues and prices read this, never the model code. */
    operationMode: text("operation_mode").notNull().default("staffed"),
    parentModelCode: text("parent_model_code")
      .references((): AnyPgColumn => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    /** False for a model that only groups others and cannot be used at a station. */
    isSelectable: boolean("is_selectable").notNull().default(true),
    estimatedDurationMinutes: integer("estimated_duration_minutes"),
    pricingMethod: text("pricing_method").notNull().default(""),
    configurationSections: text("configuration_sections").array().notNull().default([
      "vehicleTypes", "facilityRequirements", "bayRequirements", "equipmentRequirements",
      "serviceCompatibilities", "programCompatibility", "pricingRules", "workflowTemplates",
      "qcTemplates", "integrationConfiguration",
    ]),
    facilityRequirements: jsonb("facility_requirements").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    programCodes: text("program_codes").array().notNull().default([]),
    integrationConfiguration: jsonb("integration_configuration").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("active"),
    approvalStatus: text("approval_status").notNull().default("approved"),
    currentVersion: integer("current_version").notNull().default(1),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull().default(sql`current_date`),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "platform_wash_models_code_check",
      sql`${table.modelCode} ~ '^[A-Z0-9][A-Z0-9_-]{1,49}$'`,
    ),
    check("platform_wash_models_status_check", sql`${table.status} in ('draft', 'active', 'inactive', 'retired', 'suspended')`),
    check("platform_wash_models_approval_status_check", sql`${table.approvalStatus} in ('draft', 'submitted', 'approved', 'returned')`),
    check("platform_wash_models_operation_mode_check", sql`${table.operationMode} in ('self_service', 'automatic', 'staffed')`),
    check("platform_wash_models_parent_check", sql`${table.parentModelCode} is null or ${table.parentModelCode} <> ${table.modelCode}`),
    check("platform_wash_models_version_check", sql`${table.currentVersion} > 0`),
    check("platform_wash_models_duration_check", sql`${table.estimatedDurationMinutes} is null or ${table.estimatedDurationMinutes} > 0`),
    check("platform_wash_models_effective_dates_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const insertPartnerTypeSchema = createInsertSchema(partnerTypesTable).omit({ createdAt: true, updatedAt: true });
export const insertVehicleTypeSchema = createInsertSchema(vehicleTypesTable).omit({ createdAt: true, updatedAt: true });
export const insertPlatformWashModelSchema = createInsertSchema(platformWashModelsTable).omit({ createdAt: true, updatedAt: true });

export type InsertPartnerType = z.infer<typeof insertPartnerTypeSchema>;
export type InsertVehicleType = z.infer<typeof insertVehicleTypeSchema>;
export type InsertPlatformWashModel = z.infer<typeof insertPlatformWashModelSchema>;
export type PartnerType = typeof partnerTypesTable.$inferSelect;
export type VehicleType = typeof vehicleTypesTable.$inferSelect;
export type PlatformWashModel = typeof platformWashModelsTable.$inferSelect;
