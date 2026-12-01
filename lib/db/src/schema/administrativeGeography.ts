import {
  boolean,
  bigint,
  check,
  date,
  decimal,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appUsersTable } from "./accessControl";
import { locationsTable, partnersTable } from "./tenancy";

export const administrativeVersionsTable = pgTable(
  "administrative_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionCode: text("version_code").notNull().unique(),
    versionName: text("version_name").notNull(),
    sourceName: text("source_name").notNull().default(""),
    sourceReference: text("source_reference").notNull().default(""),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("draft"),
    importedAt: timestamp("imported_at", { withTimezone: true }),
    importedBy: uuid("imported_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("administrative_versions_status_idx").on(table.status, table.effectiveFrom),
    uniqueIndex("administrative_versions_single_active_unique").on(table.status).where(sql`${table.status} = 'active'`),
    check("administrative_versions_status_check", sql`${table.status} in ('draft', 'active', 'archived')`),
    check("administrative_versions_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const administrativeProvincesTable = pgTable(
  "administrative_provinces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    administrativeVersionId: uuid("administrative_version_id").notNull().references(() => administrativeVersionsTable.id, { onDelete: "restrict" }),
    provinceCode: text("province_code").notNull(),
    provinceName: text("province_name").notNull(),
    provinceNameEn: text("province_name_en"),
    administrativeType: text("administrative_type").notNull(),
    regionCode: text("region_code"),
    regionName: text("region_name"),
    centerLatitude: decimal("center_latitude", { precision: 10, scale: 7 }),
    centerLongitude: decimal("center_longitude", { precision: 10, scale: 7 }),
    boundaryGeojson: jsonb("boundary_geojson"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("administrative_provinces_version_code_unique").on(table.administrativeVersionId, table.provinceCode),
    uniqueIndex("administrative_provinces_version_id_unique").on(table.administrativeVersionId, table.id),
    index("administrative_provinces_version_name_idx").on(table.administrativeVersionId, table.provinceName),
    check("administrative_provinces_type_check", sql`${table.administrativeType} in ('province', 'municipality')`),
    check("administrative_provinces_status_check", sql`${table.status} in ('active', 'inactive')`),
    check("administrative_provinces_coordinates_check", sql`(${table.centerLatitude} is null and ${table.centerLongitude} is null) or (${table.centerLatitude} between -90 and 90 and ${table.centerLongitude} between -180 and 180)`),
    check("administrative_provinces_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const administrativeWardsTable = pgTable(
  "administrative_wards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    administrativeVersionId: uuid("administrative_version_id").notNull(),
    provinceId: uuid("province_id").notNull(),
    wardCode: text("ward_code").notNull(),
    wardName: text("ward_name").notNull(),
    wardNameEn: text("ward_name_en"),
    administrativeType: text("administrative_type").notNull(),
    centerLatitude: decimal("center_latitude", { precision: 10, scale: 7 }),
    centerLongitude: decimal("center_longitude", { precision: 10, scale: 7 }),
    boundaryGeojson: jsonb("boundary_geojson"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "administrative_wards_version_province_fk",
      columns: [table.administrativeVersionId, table.provinceId],
      foreignColumns: [administrativeProvincesTable.administrativeVersionId, administrativeProvincesTable.id],
    }).onDelete("restrict"),
    uniqueIndex("administrative_wards_version_code_unique").on(table.administrativeVersionId, table.wardCode),
    uniqueIndex("administrative_wards_id_province_unique").on(table.id, table.provinceId),
    index("administrative_wards_province_status_idx").on(table.provinceId, table.status),
    check("administrative_wards_type_check", sql`${table.administrativeType} in ('ward', 'commune', 'special_zone')`),
    check("administrative_wards_status_check", sql`${table.status} in ('active', 'inactive')`),
    check("administrative_wards_coordinates_check", sql`(${table.centerLatitude} is null and ${table.centerLongitude} is null) or (${table.centerLatitude} between -90 and 90 and ${table.centerLongitude} between -180 and 180)`),
    check("administrative_wards_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const territoriesTable = pgTable(
  "territories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    territoryCode: text("territory_code").notNull().unique(),
    territoryName: text("territory_name").notNull(),
    territoryNameEn: text("territory_name_en"),
    territoryType: text("territory_type").notNull(),
    parentTerritoryId: uuid("parent_territory_id"),
    description: text("description").notNull().default(""),
    managerUserId: uuid("manager_user_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({ name: "territories_parent_fk", columns: [table.parentTerritoryId], foreignColumns: [table.id] }).onDelete("restrict"),
    index("territories_parent_status_idx").on(table.parentTerritoryId, table.status),
    check("territories_type_check", sql`${table.territoryType} in ('national', 'region', 'province', 'custom')`),
    check("territories_status_check", sql`${table.status} in ('draft', 'active', 'inactive')`),
    check("territories_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const territoryProvincesTable = pgTable(
  "territory_provinces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    territoryId: uuid("territory_id").notNull().references(() => territoriesTable.id, { onDelete: "restrict" }),
    provinceId: uuid("province_id").notNull().references(() => administrativeProvincesTable.id, { onDelete: "restrict" }),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("territory_provinces_assignment_unique").on(table.territoryId, table.provinceId, table.effectiveFrom),
    index("territory_provinces_province_dates_idx").on(table.provinceId, table.effectiveFrom, table.effectiveTo),
    check("territory_provinces_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const territoryUserAssignmentsTable = pgTable(
  "territory_user_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    territoryId: uuid("territory_id").notNull().references(() => territoriesTable.id, { onDelete: "restrict" }),
    userId: uuid("user_id").notNull().references(() => appUsersTable.id, { onDelete: "restrict" }),
    assignmentRole: text("assignment_role").notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    isPrimary: boolean("is_primary").notNull().default(false),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("territory_user_assignments_pair_start_unique").on(table.territoryId, table.userId, table.effectiveFrom),
    index("territory_user_assignments_user_status_idx").on(table.userId, table.status),
    check("territory_user_assignments_role_check", sql`${table.assignmentRole} in ('territory_manager', 'supervisor', 'viewer')`),
    check("territory_user_assignments_status_check", sql`${table.status} in ('active', 'inactive')`),
    check("territory_user_assignments_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const partnerTerritoriesTable = pgTable(
  "partner_territories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    territoryId: uuid("territory_id").references(() => territoriesTable.id, { onDelete: "restrict" }),
    provinceId: uuid("province_id").references(() => administrativeProvincesTable.id, { onDelete: "restrict" }),
    coverageType: text("coverage_type").notNull(),
    approvalStatus: text("approval_status").notNull().default("draft"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("partner_territories_partner_status_idx").on(table.partnerId, table.approvalStatus),
    index("partner_territories_province_dates_idx").on(table.provinceId, table.effectiveFrom, table.effectiveTo),
    check("partner_territories_scope_check", sql`(${table.territoryId} is not null and ${table.provinceId} is null) or (${table.territoryId} is null and ${table.provinceId} is not null)`),
    check("partner_territories_coverage_type_check", sql`${table.coverageType} in ('development', 'operation', 'both')`),
    check("partner_territories_approval_status_check", sql`${table.approvalStatus} in ('draft', 'pending', 'approved', 'rejected', 'expired')`),
    check("partner_territories_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const siteAddressesTable = pgTable(
  "site_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    administrativeVersionId: uuid("administrative_version_id").notNull(),
    provinceId: uuid("province_id").notNull(),
    wardId: uuid("ward_id"),
    addressLine: text("address_line").notNull(),
    postalCode: text("postal_code"),
    latitude: decimal("latitude", { precision: 10, scale: 7 }),
    longitude: decimal("longitude", { precision: 10, scale: 7 }),
    googleMapsUrl: text("google_maps_url"),
    isPrimary: boolean("is_primary").notNull().default(true),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "site_addresses_version_province_fk",
      columns: [table.administrativeVersionId, table.provinceId],
      foreignColumns: [administrativeProvincesTable.administrativeVersionId, administrativeProvincesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "site_addresses_ward_province_fk",
      columns: [table.wardId, table.provinceId],
      foreignColumns: [administrativeWardsTable.id, administrativeWardsTable.provinceId],
    }).onDelete("restrict"),
    index("site_addresses_site_dates_idx").on(table.siteId, table.effectiveFrom, table.effectiveTo),
    uniqueIndex("site_addresses_current_primary_unique").on(table.siteId).where(sql`${table.isPrimary} = true and ${table.effectiveTo} is null`),
    check("site_addresses_coordinates_check", sql`(${table.latitude} is null and ${table.longitude} is null) or (${table.latitude} between -90 and 90 and ${table.longitude} between -180 and 180)`),
    check("site_addresses_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const territoryStatusHistoryTable = pgTable(
  "territory_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    territoryId: uuid("territory_id").notNull().references(() => territoriesTable.id, { onDelete: "restrict" }),
    oldStatus: text("old_status"),
    newStatus: text("new_status").notNull(),
    changeReason: text("change_reason").notNull().default(""),
    changedBy: uuid("changed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("territory_status_history_lookup_idx").on(table.territoryId, table.changedAt)],
);

export const provincePerformanceSnapshotsTable = pgTable(
  "province_performance_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provinceId: uuid("province_id").notNull().references(() => administrativeProvincesTable.id, { onDelete: "restrict" }),
    snapshotDate: date("snapshot_date", { mode: "string" }).notNull(),
    totalPartners: bigint("total_partners", { mode: "number" }).notNull().default(0),
    activePartners: bigint("active_partners", { mode: "number" }).notNull().default(0),
    totalSites: bigint("total_sites", { mode: "number" }).notNull().default(0),
    activeSites: bigint("active_sites", { mode: "number" }).notNull().default(0),
    totalBays: bigint("total_bays", { mode: "number" }).notNull().default(0),
    totalCustomers: bigint("total_customers", { mode: "number" }).notNull().default(0),
    totalVehicles: bigint("total_vehicles", { mode: "number" }).notNull().default(0),
    totalOrders: bigint("total_orders", { mode: "number" }).notNull().default(0),
    grossOrderValue: decimal("gross_order_value", { precision: 18, scale: 2 }).notNull().default("0"),
    discountAmount: decimal("discount_amount", { precision: 18, scale: 2 }).notNull().default("0"),
    refundAmount: decimal("refund_amount", { precision: 18, scale: 2 }).notNull().default("0"),
    collectedAmount: decimal("collected_amount", { precision: 18, scale: 2 }).notNull().default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("province_performance_snapshots_date_unique").on(table.provinceId, table.snapshotDate),
    index("province_performance_snapshots_date_idx").on(table.snapshotDate),
  ],
);

