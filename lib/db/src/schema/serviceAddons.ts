import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { serviceCategoriesTable } from "./serviceCategories";

export const serviceAddonsTable = pgTable(
  "service_addons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    addonCode: text("addon_code").notNull().unique(),
    addonName: text("addon_name").notNull(),
    englishName: text("english_name").notNull().default(""),
    categoryId: uuid("category_id").references(() => serviceCategoriesTable.id, { onDelete: "set null" }),
    description: text("description").notNull().default(""),
    imageUrl: text("image_url").notNull().default(""),
    status: text("status").notNull().default("active"),
    durationMinutes: integer("duration_minutes"),
    requiresStaff: boolean("requires_staff").notNull().default(true),
    requiresBay: boolean("requires_bay").notNull().default(false),
    requiresEquipment: boolean("requires_equipment").notNull().default(false),
    requiresQc: boolean("requires_qc").notNull().default(false),
    defaultPrice: numeric("default_price", { precision: 18, scale: 2 }).notNull().default("0"),
    pricingMethod: text("pricing_method").notNull().default("fixed"),
    allowDiscount: boolean("allow_discount").notNull().default(true),
    packageEligible: boolean("package_eligible").notNull().default(true),
    isOptional: boolean("is_optional").notNull().default(true),
    isMandatory: boolean("is_mandatory").notNull().default(false),
    maxQuantity: integer("max_quantity").notNull().default(1),
    selectionStage: text("selection_stage").notNull().default("order"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("service_addons_status_check", sql`${table.status} in ('active', 'suspended')`),
    check("service_addons_duration_check", sql`${table.durationMinutes} is null or ${table.durationMinutes} > 0`),
    check("service_addons_price_check", sql`${table.defaultPrice} >= 0`),
    check("service_addons_quantity_check", sql`${table.maxQuantity} > 0`),
    check("service_addons_selection_stage_check", sql`${table.selectionStage} in ('checkin', 'order', 'operation')`),
    check("service_addons_pricing_method_check", sql`${table.pricingMethod} in ('fixed', 'per_minute', 'per_unit')`),
    check("service_addons_optional_mandatory_check", sql`not (${table.isOptional} and ${table.isMandatory})`),
  ],
);

export const insertServiceAddonSchema = createInsertSchema(serviceAddonsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertServiceAddon = z.infer<typeof insertServiceAddonSchema>;
export type ServiceAddon = typeof serviceAddonsTable.$inferSelect;
