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
import { serviceCatalogItemsTable } from "./locationServices";
import { serviceCategoriesTable } from "./serviceCategories";

export const serviceMasterDetailsTable = pgTable(
  "service_master_details",
  {
    catalogItemId: uuid("catalog_item_id").primaryKey().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id").references(() => serviceCategoriesTable.id, { onDelete: "set null" }),
    englishName: text("english_name").notNull().default(""),
    shortName: text("short_name").notNull().default(""),
    customerDescription: text("customer_description").notNull().default(""),
    imageUrl: text("image_url").notNull().default(""),
    serviceType: text("service_type").notNull().default("primary"),
    serviceGroup: text("service_group").notNull().default("wash"),
    isStandalone: boolean("is_standalone").notNull().default(true),
    isPackageEligible: boolean("is_package_eligible").notNull().default(true),
    isCustomerSelectable: boolean("is_customer_selectable").notNull().default(true),
    requiresStaff: boolean("requires_staff").notNull().default(true),
    requiresBay: boolean("requires_bay").notNull().default(true),
    requiresEquipment: boolean("requires_equipment").notNull().default(false),
    requiresAppointment: boolean("requires_appointment").notNull().default(false),
    requiresQc: boolean("requires_qc").notNull().default(false),
    standardDurationMinutes: integer("standard_duration_minutes"),
    minimumDurationMinutes: integer("minimum_duration_minutes"),
    maximumDurationMinutes: integer("maximum_duration_minutes"),
    requiredStaffCount: integer("required_staff_count").notNull().default(1),
    requiredSkillLevel: text("required_skill_level").notNull().default("standard"),
    operationMethod: text("operation_method").notNull().default("manual"),
    safetyInstructions: text("safety_instructions").notNull().default(""),
    customerInstructions: text("customer_instructions").notNull().default(""),
    displayOrder: integer("display_order").notNull().default(0),
    tags: text("tags").array().notNull().default([]),
    effectiveFrom: date("effective_from", { mode: "string" }),
    effectiveTo: date("effective_to", { mode: "string" }),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("service_master_details_category_idx").on(table.categoryId, table.displayOrder),
    check("service_master_details_type_check", sql`${table.serviceType} in ('primary', 'add_on', 'other')`),
    check("service_master_details_group_check", sql`${table.serviceGroup} in ('wash', 'care', 'detailing', 'other')`),
    check("service_master_details_operation_check", sql`${table.operationMethod} in ('manual', 'automatic', 'mixed')`),
    check("service_master_details_duration_check", sql`
      (${table.standardDurationMinutes} is null or ${table.standardDurationMinutes} > 0) and
      (${table.minimumDurationMinutes} is null or ${table.minimumDurationMinutes} > 0) and
      (${table.maximumDurationMinutes} is null or ${table.maximumDurationMinutes} > 0) and
      (${table.minimumDurationMinutes} is null or ${table.maximumDurationMinutes} is null or ${table.minimumDurationMinutes} <= ${table.maximumDurationMinutes})
    `),
    check("service_master_details_staff_count_check", sql`${table.requiredStaffCount} >= 0`),
    check("service_master_details_version_check", sql`${table.version} > 0`),
    check("service_master_details_effective_dates_check", sql`${table.effectiveTo} is null or ${table.effectiveFrom} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const insertServiceMasterDetailsSchema = createInsertSchema(serviceMasterDetailsTable).omit({
  createdAt: true,
  updatedAt: true,
});

export type InsertServiceMasterDetails = z.infer<typeof insertServiceMasterDetailsSchema>;
export type ServiceMasterDetails = typeof serviceMasterDetailsTable.$inferSelect;
