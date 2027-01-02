import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { locationsTable, partnersTable } from "./tenancy";
import { serviceCatalogItemsTable } from "./locationServices";
import { locationBaysTable } from "./locationMaster";
import { vehicleTypesTable } from "./platformMasters";

export const servicePriceRecordsTable = pgTable(
  "service_price_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    catalogItemId: uuid("catalog_item_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    scopeType: text("scope_type").notNull(),
    partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    price: numeric("price", { precision: 12, scale: 2 }).notNull(),
    /** Prices by vehicle type code. A type that is not listed pays `price`. */
    vehiclePrices: jsonb("vehicle_prices").$type<Record<string, number>>().notNull().default({}),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("pending"),
    reason: text("reason").notNull(),
    requestedBy: uuid("requested_by").notNull().references(() => appUsersTable.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedBy: uuid("reviewed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewReason: text("review_reason"),
  },
  (table) => [
    check("service_price_records_scope_check", sql`
      (${table.scopeType} = 'platform' and ${table.partnerId} is null and ${table.locationId} is null) or
      (${table.scopeType} = 'partner' and ${table.partnerId} is not null and ${table.locationId} is null) or
      (${table.scopeType} = 'location' and ${table.partnerId} is null and ${table.locationId} is not null)
    `),
    check("service_price_records_status_check", sql`${table.status} in ('pending', 'approved', 'rejected')`),
    check("service_price_records_price_check", sql`${table.price} >= 0`),
    check(
      "service_price_records_effective_dates_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    uniqueIndex("service_price_records_platform_start_unique")
      .on(table.catalogItemId, table.effectiveFrom)
      .where(sql`${table.scopeType} = 'platform'`),
    uniqueIndex("service_price_records_partner_start_unique")
      .on(table.partnerId, table.catalogItemId, table.effectiveFrom)
      .where(sql`${table.scopeType} = 'partner'`),
    uniqueIndex("service_price_records_location_start_unique")
      .on(table.locationId, table.catalogItemId, table.effectiveFrom)
      .where(sql`${table.scopeType} = 'location'`),
    index("service_price_records_scope_status_idx").on(table.scopeType, table.partnerId, table.locationId, table.status, table.effectiveFrom),
    index("service_price_records_catalog_status_idx").on(table.catalogItemId, table.status, table.effectiveFrom),
  ],
);

/**
 * The range a price must stay in. A platform policy (no partner) binds every price; a partner policy lies inside it and
 * binds that partner's stations. A changed policy is a new row, the old one is retired and kept.
 */
export const servicePricePoliciesTable = pgTable("service_price_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  catalogItemId: uuid("catalog_item_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
  vehicleTypeCode: text("vehicle_type_code").references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
  partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
  minPrice: numeric("min_price", { precision: 12, scale: 2 }).notNull(),
  maxPrice: numeric("max_price", { precision: 12, scale: 2 }),
  status: text("status").notNull().default("active"),
  reason: text("reason").notNull(),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  retiredBy: uuid("retired_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  retiredAt: timestamp("retired_at", { withTimezone: true }),
}, (table) => [
  check("service_price_policies_range_check", sql`${table.minPrice} >= 0 and (${table.maxPrice} is null or ${table.maxPrice} >= ${table.minPrice})`),
  check("service_price_policies_status_check", sql`${table.status} in ('active', 'retired')`),
  uniqueIndex("service_price_policies_active_unique")
    .on(table.catalogItemId, sql`coalesce(${table.vehicleTypeCode}, '')`, sql`coalesce(${table.partnerId}, '00000000-0000-0000-0000-000000000000'::uuid)`)
    .where(sql`${table.status} = 'active'`),
  index("service_price_policies_partner_idx").on(table.partnerId, table.status),
]);

/** Bays a station reserves for a service. A service without rows runs in every bay whose wash model supports it. */
export const stationServiceBaysTable = pgTable("station_service_bays", {
  id: uuid("id").primaryKey().defaultRandom(),
  locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "cascade" }),
  catalogItemId: uuid("catalog_item_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
  bayId: uuid("bay_id").notNull().references(() => locationBaysTable.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("station_service_bays_unique").on(table.locationId, table.catalogItemId, table.bayId),
  index("station_service_bays_bay_idx").on(table.bayId),
]);
