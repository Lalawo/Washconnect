import {
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./branches";
import { businessModelsTable } from "./businessModels";
import { partnerTypesTable } from "./platformMasters";

export const organizationTypesTable = pgTable(
  "organization_types",
  {
    code: text("code").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("organization_types_code_check", sql`${table.code} ~ '^[A-Z][A-Z0-9_]{1,49}$'`),
    check("organization_types_status_check", sql`${table.status} in ('active', 'inactive')`),
  ],
);

export const organizationsTable = pgTable(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationCode: text("organization_code").notNull().unique(),
    organizationName: text("organization_name").notNull(),
    organizationTypeCode: text("organization_type_code")
      .references(() => organizationTypesTable.code, { onDelete: "restrict" }),
    businessModelCode: text("business_model_code").references(() => businessModelsTable.code, { onDelete: "restrict" }),
    taxCode: text("tax_code").unique(),
    legalRepresentative: text("legal_representative").notNull().default(""),
    contactName: text("contact_name").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    contactEmail: text("contact_email").notNull().default(""),
    address: text("address").notNull().default(""),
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
    partnerTypeCode: text("partner_type_code").references(() => partnerTypesTable.typeCode, { onDelete: "restrict" }),
    partnerCode: text("partner_code").notNull().unique(),
    partnerName: text("partner_name").notNull(),
    taxCode: text("tax_code").unique(),
    legalEntityName: text("legal_entity_name").notNull().default(""),
    businessRegistrationNumber: text("business_registration_number").notNull().default(""),
    registeredAddress: text("registered_address").notNull().default(""),
    representativeName: text("representative_name").notNull().default(""),
    representativeTitle: text("representative_title").notNull().default(""),
    websiteUrl: text("website_url").notNull().default(""),
    settlementBankName: text("settlement_bank_name").notNull().default(""),
    settlementAccountHolder: text("settlement_account_holder").notNull().default(""),
    settlementAccountLast4: text("settlement_account_last4").notNull().default(""),
    settlementBranch: text("settlement_branch").notNull().default(""),
    onboardingStatus: text("onboarding_status").notNull().default("draft"),
    onboardingReviewNote: text("onboarding_review_note").notNull().default(""),
    contactName: text("contact_name").notNull().default(""),
    contactEmail: text("contact_email").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("partners_organization_idx").on(table.organizationId),
    index("partners_type_status_idx").on(table.partnerTypeCode, table.status),
    check(
      "partners_onboarding_status_check",
      sql`${table.onboardingStatus} in ('draft', 'submitted', 'approved', 'returned')`,
    ),
    check(
      "partners_settlement_account_last4_check",
      sql`${table.settlementAccountLast4} = '' or ${table.settlementAccountLast4} ~ '^[0-9]{4}$'`,
    ),
  ],
);

export const countriesTable = pgTable(
  "countries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    countryCode: text("country_code").notNull().unique(),
    countryName: text("country_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("countries_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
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
    countryId: uuid("country_id").notNull().references(() => countriesTable.id, { onDelete: "restrict" }),
    regionId: uuid("region_id").notNull().references(() => regionsTable.id, { onDelete: "restrict" }),
    provinceCode: text("province_code").notNull().unique(),
    provinceName: text("province_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [index("provinces_region_idx").on(table.regionId)],
);

export const districtsTable = pgTable(
  "districts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provinceId: uuid("province_id").notNull().references(() => provincesTable.id, { onDelete: "restrict" }),
    districtCode: text("district_code").notNull(),
    districtName: text("district_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("districts_province_code_unique").on(table.provinceId, table.districtCode),
    uniqueIndex("districts_id_province_unique").on(table.id, table.provinceId),
    index("districts_province_status_idx").on(table.provinceId, table.status),
    check("districts_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const wardsTable = pgTable(
  "wards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    districtId: uuid("district_id").notNull().references(() => districtsTable.id, { onDelete: "restrict" }),
    wardCode: text("ward_code").notNull(),
    wardName: text("ward_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wards_district_code_unique").on(table.districtId, table.wardCode),
    uniqueIndex("wards_id_district_unique").on(table.id, table.districtId),
    index("wards_district_status_idx").on(table.districtId, table.status),
    check("wards_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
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
    districtId: uuid("district_id").references(() => districtsTable.id, { onDelete: "restrict" }),
    wardId: uuid("ward_id").references(() => wardsTable.id, { onDelete: "restrict" }),
    legacyBranchId: integer("legacy_branch_id").references(() => branchesTable.id, { onDelete: "restrict" }),
    locationCode: text("location_code").notNull(),
    locationName: text("location_name").notNull(),
    developmentProfile: jsonb("development_profile").$type<LocationDevelopmentProfile>().notNull().default(sql`'{"englishName":"","siteType":"","siteCategory":"","timezone":"Asia/Ho_Chi_Minh","expectedStaffCount":null,"contacts":[],"holidaySchedule":[],"managementNotes":""}'::jsonb`),
    address: text("address").notNull().default(""),
    googleMapsUrl: text("google_maps_url").notNull().default(""),
    contactName: text("contact_name").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    contactEmail: text("contact_email").notNull().default(""),
    developmentType: text("development_type").notNull().default("franchise"),
    legalEntityName: text("legal_entity_name").notNull().default(""),
    taxCode: text("tax_code").notNull().default(""),
    businessRegistrationNumber: text("business_registration_number").notNull().default(""),
    propertyOwnership: text("property_ownership").notNull().default("other"),
    leaseExpiryDate: date("lease_expiry_date", { mode: "string" }),
    landAreaSqm: integer("land_area_sqm"),
    builtUpAreaSqm: integer("built_up_area_sqm"),
    plannedBayCount: integer("planned_bay_count"),
    expectedDailyCapacity: integer("expected_daily_capacity"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    plannedOpeningDate: date("planned_opening_date", { mode: "string" }),
    /** How the whole station runs. Null for stations opened before this field existed. */
    operatingModel: text("operating_model"),
    status: text("status").notNull().default("unassigned"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("locations_partner_code_unique").on(table.partnerId, table.locationCode),
    uniqueIndex("locations_legacy_branch_unique").on(table.legacyBranchId),
    index("locations_partner_status_idx").on(table.partnerId, table.status),
    index("locations_province_idx").on(table.provinceId),
    check(
      "locations_status_check",
      sql`${table.status} in ('unassigned', 'setup', 'ready', 'active', 'suspended', 'maintenance', 'closed')`,
    ),
    check(
      "locations_operating_model_check",
      sql`${table.operatingModel} is null or ${table.operatingModel} in ('self_service', 'automatic', 'hybrid', 'staffed')`,
    ),
    check(
      "locations_development_type_check",
      sql`${table.developmentType} in ('company_owned', 'franchise', 'licensed', 'joint_venture')`,
    ),
    check(
      "locations_property_ownership_check",
      sql`${table.propertyOwnership} in ('owned', 'leased', 'subleased', 'other')`,
    ),
    check(
      "locations_coordinate_pair_check",
      sql`(${table.latitude} is null and ${table.longitude} is null) or (${table.latitude} between -90 and 90 and ${table.longitude} between -180 and 180)`,
    ),
    check(
      "locations_nonnegative_site_capacity_check",
      sql`(${table.landAreaSqm} is null or ${table.landAreaSqm} >= 0) and (${table.builtUpAreaSqm} is null or ${table.builtUpAreaSqm} >= 0) and (${table.plannedBayCount} is null or ${table.plannedBayCount} >= 0) and (${table.expectedDailyCapacity} is null or ${table.expectedDailyCapacity} >= 0)`,
    ),
    check(
      "locations_district_requires_province_check",
      sql`${table.districtId} is null or ${table.provinceId} is not null`,
    ),
    check(
      "locations_ward_requires_district_check",
      sql`${table.wardId} is null or ${table.districtId} is not null`,
    ),
    foreignKey({
      columns: [table.districtId, table.provinceId],
      foreignColumns: [districtsTable.id, districtsTable.provinceId],
      name: "locations_district_province_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.wardId, table.districtId],
      foreignColumns: [wardsTable.id, wardsTable.districtId],
      name: "locations_ward_district_fk",
    }).onDelete("restrict"),
  ],
);

export type LocationDevelopmentProfile = {
  englishName: string;
  siteType: string;
  siteCategory: string;
  timezone: string;
  expectedStaffCount: number | null;
  contacts: Array<{ role: string; name: string; phone: string; email: string }>;
  holidaySchedule: Array<{ date: string; name: string; isClosed: boolean; opensAt: string | null; closesAt: string | null }>;
  managementNotes: string;
};

export const insertOrganizationSchema = createInsertSchema(organizationsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertCountrySchema = createInsertSchema(countriesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertDistrictSchema = createInsertSchema(districtsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWardSchema = createInsertSchema(wardsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type InsertCountry = z.infer<typeof insertCountrySchema>;
export type InsertDistrict = z.infer<typeof insertDistrictSchema>;
export type InsertWard = z.infer<typeof insertWardSchema>;
export type Organization = typeof organizationsTable.$inferSelect;
export type Partner = typeof partnersTable.$inferSelect;
export type Brand = typeof brandsTable.$inferSelect;
export type Location = typeof locationsTable.$inferSelect;
export type Region = typeof regionsTable.$inferSelect;
export type Province = typeof provincesTable.$inferSelect;
export type Country = typeof countriesTable.$inferSelect;
export type District = typeof districtsTable.$inferSelect;
export type Ward = typeof wardsTable.$inferSelect;
