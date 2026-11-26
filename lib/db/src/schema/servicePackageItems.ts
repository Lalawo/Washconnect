import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { serviceAddonsTable } from "./serviceAddons";
import { serviceCatalogItemsTable } from "./locationServices";
import { servicePackagesTable } from "./packages";

export const servicePackageItemsTable = pgTable(
  "service_package_items",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id").notNull().references(() => servicePackagesTable.id, { onDelete: "restrict" }),
    serviceId: uuid("service_id").references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    addonId: uuid("addon_id").references(() => serviceAddonsTable.id, { onDelete: "restrict" }),
    itemCode: text("item_code").notNull(),
    itemNameSnapshot: text("item_name_snapshot").notNull(),
    quantity: integer("quantity").notNull(),
    quantityUnit: text("quantity_unit").notNull().default("visit"),
    redemptionMode: text("redemption_mode").notNull().default("per_service"),
    maxQuantityPerOrder: integer("max_quantity_per_order").notNull().default(1),
    isOptional: boolean("is_optional").notNull().default(false),
    isRequired: boolean("is_required").notNull().default(true),
    validityDays: integer("validity_days"),
    priceAllocation: numeric("price_allocation", { precision: 18, scale: 2 }).notNull().default("0"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("service_package_items_code_unique").on(table.packageId, table.itemCode),
    index("service_package_items_service_idx").on(table.serviceId),
    index("service_package_items_addon_idx").on(table.addonId),
    check("service_package_items_exactly_one_catalog_item_check", sql`(${table.serviceId} is not null) <> (${table.addonId} is not null)`),
    check("service_package_items_quantity_check", sql`${table.quantity} > 0 and ${table.maxQuantityPerOrder} > 0`),
    check("service_package_items_validity_check", sql`${table.validityDays} is null or ${table.validityDays} > 0`),
    check("service_package_items_price_check", sql`${table.priceAllocation} >= 0`),
    check("service_package_items_sort_order_check", sql`${table.sortOrder} >= 0`),
  ],
);

export const insertServicePackageItemSchema = createInsertSchema(servicePackageItemsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertServicePackageItem = z.infer<typeof insertServicePackageItemSchema>;
export type ServicePackageItem = typeof servicePackageItemsTable.$inferSelect;
