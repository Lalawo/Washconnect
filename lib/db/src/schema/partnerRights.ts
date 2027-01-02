import { sql } from "drizzle-orm";
import { check, date, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { serviceCatalogItemsTable } from "./locationServices";
import { locationsTable, partnersTable } from "./tenancy";

/** Which catalog services a partner may offer: at every station, or at one station only. */
export const partnerServiceAuthorizationsTable = pgTable(
  "partner_service_authorizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    catalogItemId: uuid("catalog_item_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    /** Null means every station of the partner. */
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull().default(sql`current_date`),
    effectiveTo: date("effective_to", { mode: "string" }),
    note: text("note").notNull().default(""),
    revokedReason: text("revoked_reason").notNull().default(""),
    grantedBy: uuid("granted_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("partner_service_authorizations_network_unique").on(table.partnerId, table.catalogItemId)
      .where(sql`${table.status} = 'active' and ${table.locationId} is null`),
    uniqueIndex("partner_service_authorizations_station_unique").on(table.partnerId, table.catalogItemId, table.locationId)
      .where(sql`${table.status} = 'active' and ${table.locationId} is not null`),
    index("partner_service_authorizations_partner_idx").on(table.partnerId, table.status),
    check("partner_service_authorizations_status_check", sql`${table.status} in ('active', 'revoked')`),
    check("partner_service_authorizations_dates_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export type PartnerServiceAuthorization = typeof partnerServiceAuthorizationsTable.$inferSelect;
