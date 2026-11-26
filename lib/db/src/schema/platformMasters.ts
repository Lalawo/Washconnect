import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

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
    typeName: text("type_name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("vehicle_types_code_check", sql`${table.typeCode} in ('MOTORCYCLE', 'CAR')`),
    check("vehicle_types_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const platformWashModelsTable = pgTable(
  "platform_wash_models",
  {
    modelCode: text("model_code").primaryKey(),
    modelName: text("model_name").notNull(),
    description: text("description").notNull().default(""),
    operatingMethod: text("operating_method").notNull().default(""),
    pricingMethod: text("pricing_method").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "platform_wash_models_code_check",
      sql`${table.modelCode} in ('SELF_WASH', 'AUTOMATIC_WASH')`,
    ),
    check("platform_wash_models_status_check", sql`${table.status} in ('active', 'suspended')`),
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
