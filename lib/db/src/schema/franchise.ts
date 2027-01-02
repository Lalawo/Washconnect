import { sql } from "drizzle-orm";
import {
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import { brandsTable, districtsTable, locationsTable, partnersTable, provincesTable, wardsTable } from "./tenancy";
import { washModelsTable } from "./locationMaster";

export const franchiseApplicationsTable = pgTable(
  "franchise_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
    applicantType: text("applicant_type").notNull(),
    applicantName: text("applicant_name").notNull(),
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    provinceId: uuid("province_id").references(() => provincesTable.id, { onDelete: "restrict" }),
    investmentType: text("investment_type").notNull(),
    plannedLocationCount: integer("planned_location_count").notNull(),
    status: text("status").notNull().default("draft"),
    applicationNotes: text("application_notes").notNull().default(""),
    reviewNotes: text("review_notes").notNull().default(""),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("franchise_applications_status_created_idx").on(table.status, table.createdAt),
    index("franchise_applications_partner_idx").on(table.partnerId, table.createdAt),
    index("franchise_applications_province_status_idx").on(table.provinceId, table.status),
    check("franchise_applications_type_check", sql`${table.applicantType} in ('company', 'individual')`),
    check(
      "franchise_applications_status_check",
      sql`${table.status} in ('draft', 'submitted', 'needs_information', 'approved', 'rejected')`,
    ),
    check("franchise_applications_count_check", sql`${table.plannedLocationCount} > 0`),
  ],
);

export const franchiseContractsTable = pgTable(
  "franchise_contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    applicationId: uuid("application_id").references(() => franchiseApplicationsTable.id, { onDelete: "restrict" }),
    contractNumber: text("contract_number").notNull().unique(),
    contractType: text("contract_type").notNull().default("franchise"),
    status: text("status").notNull().default("draft"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    renewalAt: date("renewal_at", { mode: "string" }),
    committedLocationCount: integer("committed_location_count").notNull().default(0),
    developmentRights: text("development_rights").notNull().default(""),
    termsSummary: text("terms_summary").notNull().default(""),
    documentLabel: text("document_label").notNull().default(""),
    documentReference: text("document_reference").notNull().default(""),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("franchise_contracts_partner_status_idx").on(table.partnerId, table.status),
    index("franchise_contracts_application_idx").on(table.applicationId),
    check("franchise_contracts_type_check", sql`${table.contractType} in ('franchise', 'partnership', 'renewal', 'amendment')`),
    check("franchise_contracts_status_check", sql`${table.status} in ('draft', 'active', 'expired', 'terminated')`),
    check("franchise_contracts_committed_count_check", sql`${table.committedLocationCount} >= 0`),
    check(
      "franchise_contracts_date_range_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

export const franchiseTerritoriesTable = pgTable(
  "franchise_territories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    contractId: uuid("contract_id").notNull().references(() => franchiseContractsTable.id, { onDelete: "restrict" }),
    scopeLevel: text("scope_level").notNull(),
    provinceId: uuid("province_id").notNull().references(() => provincesTable.id, { onDelete: "restrict" }),
    districtId: uuid("district_id"),
    wardId: uuid("ward_id"),
    territoryMode: text("territory_mode").notNull(),
    status: text("status").notNull().default("active"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("franchise_territories_partner_status_idx").on(table.partnerId, table.status),
    index("franchise_territories_province_dates_idx").on(table.provinceId, table.effectiveFrom, table.effectiveTo),
    index("franchise_territories_contract_idx").on(table.contractId),
    foreignKey({
      columns: [table.districtId, table.provinceId],
      foreignColumns: [districtsTable.id, districtsTable.provinceId],
      name: "franchise_territories_district_province_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.wardId, table.districtId],
      foreignColumns: [wardsTable.id, wardsTable.districtId],
      name: "franchise_territories_ward_district_fk",
    }).onDelete("restrict"),
    check(
      "franchise_territories_scope_level_check",
      sql`${table.scopeLevel} in ('province', 'district', 'ward')`,
    ),
    check(
      "franchise_territories_scope_shape_check",
      sql`(
        ${table.scopeLevel} = 'province' and ${table.districtId} is null and ${table.wardId} is null
      ) or (
        ${table.scopeLevel} = 'district' and ${table.districtId} is not null and ${table.wardId} is null
      ) or (
        ${table.scopeLevel} = 'ward' and ${table.districtId} is not null and ${table.wardId} is not null
      )`,
    ),
    check(
      "franchise_territories_mode_check",
      sql`${table.territoryMode} in ('exclusive', 'non_exclusive', 'requires_approval', 'open')`,
    ),
    check("franchise_territories_status_check", sql`${table.status} in ('active', 'suspended', 'expired')`),
    check(
      "franchise_territories_date_range_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

export const franchiseLocationProposalsTable = pgTable(
  "franchise_location_proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    brandId: uuid("brand_id").references(() => brandsTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    locationName: text("location_name").notNull(),
    address: text("address").notNull(),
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
    provinceId: uuid("province_id").notNull().references(() => provincesTable.id, { onDelete: "restrict" }),
    districtId: uuid("district_id"),
    wardId: uuid("ward_id"),
    washModelId: uuid("wash_model_id").references(() => washModelsTable.id, { onDelete: "restrict" }),
    plannedOpeningDate: date("planned_opening_date", { mode: "string" }).notNull(),
    status: text("status").notNull().default("submitted"),
    proposalNotes: text("proposal_notes").notNull().default(""),
    reviewNotes: text("review_notes").notNull().default(""),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("franchise_location_proposals_partner_status_idx").on(table.partnerId, table.status, table.createdAt),
    index("franchise_location_proposals_province_status_idx").on(table.provinceId, table.status),
    index("franchise_location_proposals_wash_model_idx").on(table.washModelId, table.status),
    uniqueIndex("franchise_location_proposals_location_unique").on(table.locationId),
    foreignKey({
      columns: [table.districtId, table.provinceId],
      foreignColumns: [districtsTable.id, districtsTable.provinceId],
      name: "franchise_location_proposals_district_province_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.wardId, table.districtId],
      foreignColumns: [wardsTable.id, wardsTable.districtId],
      name: "franchise_location_proposals_ward_district_fk",
    }).onDelete("restrict"),
    check(
      "franchise_location_proposals_status_check",
      sql`${table.status} in ('submitted', 'needs_information', 'approved', 'rejected')`,
    ),
    check(
      "franchise_location_proposals_development_type_check",
      sql`${table.developmentType} in ('company_owned', 'franchise', 'licensed', 'joint_venture')`,
    ),
    check(
      "franchise_location_proposals_property_ownership_check",
      sql`${table.propertyOwnership} in ('owned', 'leased', 'subleased', 'other')`,
    ),
    check(
      "franchise_location_proposals_coordinate_pair_check",
      sql`(${table.latitude} is null and ${table.longitude} is null) or (${table.latitude} between -90 and 90 and ${table.longitude} between -180 and 180)`,
    ),
    check(
      "franchise_location_proposals_nonnegative_site_capacity_check",
      sql`(${table.landAreaSqm} is null or ${table.landAreaSqm} >= 0) and (${table.builtUpAreaSqm} is null or ${table.builtUpAreaSqm} >= 0) and (${table.plannedBayCount} is null or ${table.plannedBayCount} >= 0) and (${table.expectedDailyCapacity} is null or ${table.expectedDailyCapacity} >= 0)`,
    ),
    check(
      "franchise_location_proposals_district_required_for_ward_check",
      sql`${table.wardId} is null or ${table.districtId} is not null`,
    ),
  ],
);

export const franchiseLocationMilestonesTable = pgTable(
  "franchise_location_milestones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    proposalId: uuid("proposal_id").notNull().references(() => franchiseLocationProposalsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    plannedDate: date("planned_date", { mode: "string" }).notNull(),
    status: text("status").notNull().default("planned"),
    notes: text("notes").notNull().default(""),
    updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("franchise_location_milestones_proposal_date_idx").on(table.proposalId, table.plannedDate),
    check("franchise_location_milestones_status_check", sql`${table.status} in ('planned', 'in_progress', 'completed')`),
  ],
);

export const franchiseLocationProposalEventsTable = pgTable(
  "franchise_location_proposal_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    proposalId: uuid("proposal_id").notNull().references(() => franchiseLocationProposalsTable.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    beforeData: jsonb("before_data").$type<Record<string, unknown> | null>(),
    afterData: jsonb("after_data").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("franchise_location_proposal_events_proposal_created_idx").on(table.proposalId, table.createdAt),
  ],
);

export const franchiseFeeSchedulesTable = pgTable(
  "franchise_fee_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().unique().references(() => partnersTable.id, { onDelete: "restrict" }),
    royaltyRatePercent: numeric("royalty_rate_percent", { precision: 5, scale: 2 }).notNull(),
    royaltyPeriod: text("royalty_period").notNull().default("monthly"),
    annualFeePerSite: numeric("annual_fee_per_site", { precision: 15, scale: 2 }).notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: text("status").notNull().default("active"),
    notes: text("notes").notNull().default(""),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("franchise_fee_schedules_status_effective_idx").on(table.status, table.effectiveFrom, table.effectiveTo),
    check("franchise_fee_schedules_royalty_rate_check", sql`${table.royaltyRatePercent} between 0 and 100`),
    check("franchise_fee_schedules_annual_site_fee_check", sql`${table.annualFeePerSite} >= 0`),
    check("franchise_fee_schedules_period_check", sql`${table.royaltyPeriod} in ('monthly', 'quarterly', 'annual')`),
    check("franchise_fee_schedules_status_check", sql`${table.status} in ('active', 'suspended')`),
    check("franchise_fee_schedules_date_range_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const franchiseFeeChargesTable = pgTable(
  "franchise_fee_charges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    scheduleId: uuid("schedule_id").notNull().references(() => franchiseFeeSchedulesTable.id, { onDelete: "restrict" }),
    feeType: text("fee_type").notNull(),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    serviceValueBase: numeric("service_value_base", { precision: 15, scale: 2 }).notNull().default("0"),
    royaltyRatePercent: numeric("royalty_rate_percent", { precision: 5, scale: 2 }).notNull().default("0"),
    royaltyAmount: numeric("royalty_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    annualFeePerSite: numeric("annual_fee_per_site", { precision: 15, scale: 2 }).notNull().default("0"),
    siteCount: integer("site_count").notNull().default(0),
    fixedFeeAmount: numeric("fixed_fee_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    totalAmount: numeric("total_amount", { precision: 15, scale: 2 }).notNull(),
    status: text("status").notNull().default("draft"),
    notes: text("notes").notNull().default(""),
    paymentReference: text("payment_reference").notNull().default(""),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidBy: uuid("paid_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("franchise_fee_charges_period_unique").on(table.partnerId, table.feeType, table.periodStart, table.periodEnd),
    index("franchise_fee_charges_partner_status_period_idx").on(table.partnerId, table.status, table.periodStart),
    check("franchise_fee_charges_type_check", sql`${table.feeType} in ('royalty', 'annual_site_fee')`),
    check("franchise_fee_charges_status_check", sql`${table.status} in ('draft', 'approved', 'paid', 'void')`),
    check("franchise_fee_charges_period_check", sql`${table.periodEnd} >= ${table.periodStart}`),
    check("franchise_fee_charges_amounts_check", sql`
      ${table.serviceValueBase} >= 0 and ${table.royaltyRatePercent} between 0 and 100 and
      ${table.royaltyAmount} >= 0 and ${table.annualFeePerSite} >= 0 and
      ${table.siteCount} >= 0 and ${table.fixedFeeAmount} >= 0 and ${table.totalAmount} >= 0
    `),
  ],
);

export const insertFranchiseApplicationSchema = createInsertSchema(franchiseApplicationsTable).omit({
  id: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedBy: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
});
export const insertFranchiseContractSchema = createInsertSchema(franchiseContractsTable).omit({
  id: true,
  createdBy: true,
  updatedBy: true,
  createdAt: true,
  updatedAt: true,
});
export const insertFranchiseTerritorySchema = createInsertSchema(franchiseTerritoriesTable).omit({
  id: true,
  createdBy: true,
  updatedBy: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertFranchiseApplication = z.infer<typeof insertFranchiseApplicationSchema>;
export type InsertFranchiseContract = z.infer<typeof insertFranchiseContractSchema>;
export type InsertFranchiseTerritory = z.infer<typeof insertFranchiseTerritorySchema>;
export type FranchiseApplication = typeof franchiseApplicationsTable.$inferSelect;
export type FranchiseContract = typeof franchiseContractsTable.$inferSelect;
export type FranchiseTerritory = typeof franchiseTerritoriesTable.$inferSelect;
export type FranchiseLocationProposal = typeof franchiseLocationProposalsTable.$inferSelect;
export type FranchiseLocationMilestone = typeof franchiseLocationMilestonesTable.$inferSelect;
export type FranchiseLocationProposalEvent = typeof franchiseLocationProposalEventsTable.$inferSelect;
export type FranchiseFeeSchedule = typeof franchiseFeeSchedulesTable.$inferSelect;
export type FranchiseFeeCharge = typeof franchiseFeeChargesTable.$inferSelect;
