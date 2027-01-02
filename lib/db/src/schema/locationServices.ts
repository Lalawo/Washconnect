import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { locationsTable } from "./tenancy";

export const serviceCatalogItemsTable = pgTable(
  "service_catalog_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    itemType: text("item_type").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("service_catalog_items_type_check", sql`${table.itemType} in ('service', 'amenity')`),
    check("service_catalog_items_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const locationServiceAssignmentsTable = pgTable(
  "location_service_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    catalogItemId: uuid("catalog_item_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    enabled: boolean("enabled").notNull().default(true),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("active"),
    /** Where the station sells the service: its kiosks, its counter, the customer app. */
    salesChannels: text("sales_channels").array().notNull().default(sql`ARRAY['kiosk', 'counter', 'online']::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("location_service_assignments_effective_unique").on(
      table.locationId,
      table.catalogItemId,
      table.effectiveFrom,
    ),
    index("location_service_assignments_lookup_idx").on(table.locationId, table.status, table.enabled),
    check(
      "location_service_assignments_effective_dates_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check("location_service_assignments_channels_check", sql`${table.salesChannels} <@ ARRAY['kiosk', 'counter', 'online']::text[]`),
    check("location_service_assignments_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);
