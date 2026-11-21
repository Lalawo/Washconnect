import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./branches";

export const organizationsTable = pgTable(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationCode: text("organization_code").notNull().unique(),
    organizationName: text("organization_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
);

export const partnersTable = pgTable(
  "partners",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizationsTable.id, { onDelete: "restrict" }),
    partnerCode: text("partner_code").notNull().unique(),
    partnerName: text("partner_name").notNull(),
    contactName: text("contact_name").notNull().default(""),
    contactEmail: text("contact_email").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [index("partners_organization_idx").on(table.organizationId)],
);

export const regionsTable = pgTable(
  "regions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    regionCode: text("region_code").notNull().unique(),
    regionName: text("region_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
);

export const provincesTable = pgTable(
  "provinces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    regionId: uuid("region_id").notNull().references(() => regionsTable.id, { onDelete: "restrict" }),
    provinceCode: text("province_code").notNull().unique(),
    provinceName: text("province_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [index("provinces_region_idx").on(table.regionId)],
);

export const brandsTable = pgTable("brands", {
  id: uuid("id").primaryKey().defaultRandom(),
  brandCode: text("brand_code").notNull().unique(),
  brandName: text("brand_name").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const partnerBrandsTable = pgTable(
  "partner_brands",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    brandId: uuid("brand_id").notNull().references(() => brandsTable.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("partner_brands_pair_unique").on(table.partnerId, table.brandId),
    index("partner_brands_brand_idx").on(table.brandId),
  ],
);

export const locationsTable = pgTable(
  "locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
    brandId: uuid("brand_id").references(() => brandsTable.id, { onDelete: "restrict" }),
    provinceId: uuid("province_id").references(() => provincesTable.id, { onDelete: "restrict" }),
    legacyBranchId: integer("legacy_branch_id").references(() => branchesTable.id, { onDelete: "restrict" }),
    locationCode: text("location_code").notNull(),
    locationName: text("location_name").notNull(),
    address: text("address").notNull().default(""),
    status: text("status").notNull().default("unassigned"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("locations_partner_code_unique").on(table.partnerId, table.locationCode),
    uniqueIndex("locations_legacy_branch_unique").on(table.legacyBranchId),
    index("locations_partner_status_idx").on(table.partnerId, table.status),
    index("locations_province_idx").on(table.provinceId),
  ],
);

export const insertOrganizationSchema = createInsertSchema(organizationsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type Organization = typeof organizationsTable.$inferSelect;
export type Partner = typeof partnersTable.$inferSelect;
export type Brand = typeof brandsTable.$inferSelect;
export type Location = typeof locationsTable.$inferSelect;
export type Region = typeof regionsTable.$inferSelect;
export type Province = typeof provincesTable.$inferSelect;
