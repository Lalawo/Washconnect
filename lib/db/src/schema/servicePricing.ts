import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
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

export const servicePriceRecordsTable = pgTable(
  "service_price_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    catalogItemId: uuid("catalog_item_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    scopeType: text("scope_type").notNull(),
    partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    price: numeric("price", { precision: 12, scale: 2 }).notNull(),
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

