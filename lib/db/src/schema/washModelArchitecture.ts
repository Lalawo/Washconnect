import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import { locationBaysTable, locationWashModelsTable, washModelsTable } from "./locationMaster";
import { platformWashModelsTable, vehicleTypesTable } from "./platformMasters";
import { serviceCatalogItemsTable } from "./locationServices";
import { locationsTable, partnersTable } from "./tenancy";
import { franchiseLocationProposalsTable } from "./franchise";

export const partnerWashModelPermissionsTable = pgTable(
  "partner_wash_model_permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    permissionStatus: text("permission_status").notNull().default("active"),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull().defaultNow(),
    validTo: timestamp("valid_to", { withTimezone: true }),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    revokedReason: text("revoked_reason").notNull().default(""),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("partner_wash_model_permissions_active_unique")
      .on(table.partnerId, table.platformModelCode)
      .where(sql`${table.permissionStatus} = 'active'`),
    index("partner_wash_model_permissions_partner_idx").on(table.partnerId, table.permissionStatus, table.validFrom),
    check(
      "partner_wash_model_permissions_status_check",
      sql`${table.permissionStatus} in ('active', 'inactive')`,
    ),
    check(
      "partner_wash_model_permissions_validity_check",
      sql`${table.validTo} is null or ${table.validTo} >= ${table.validFrom}`,
    ),
  ],
);

export const washModelVehicleTypesTable = pgTable(
  "wash_model_vehicle_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    vehicleTypeCode: text("vehicle_type_code").notNull()
      .references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    isSupported: boolean("is_supported").notNull().default(true),
    requirements: jsonb("requirements").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_model_vehicle_types_model_vehicle_unique").on(table.platformModelCode, table.vehicleTypeCode),
    index("wash_model_vehicle_types_vehicle_idx").on(table.vehicleTypeCode, table.status),
    check("wash_model_vehicle_types_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const washModelEquipmentRequirementsTable = pgTable(
  "wash_model_equipment_requirements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    equipmentCode: text("equipment_code").notNull(),
    equipmentName: text("equipment_name").notNull(),
    required: boolean("required").notNull().default(false),
    minimumQuantity: integer("minimum_quantity").notNull().default(1),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_model_equipment_requirements_model_code_unique").on(table.platformModelCode, table.equipmentCode),
    check("wash_model_equipment_requirements_quantity_check", sql`${table.minimumQuantity} > 0`),
    check("wash_model_equipment_requirements_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const washModelBayRequirementsTable = pgTable(
  "wash_model_bay_requirements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    bayType: text("bay_type").notNull(),
    minimumCount: integer("minimum_count").notNull().default(1),
    required: boolean("required").notNull().default(true),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_model_bay_requirements_model_type_unique").on(table.platformModelCode, table.bayType),
    check(
      "wash_model_bay_requirements_type_check",
      sql`${table.bayType} in ('MANUAL_BAY', 'SELF_SERVICE_BAY', 'AUTOMATIC_BAY', 'WAITING_BAY', 'DETAILING_BAY')`,
    ),
    check("wash_model_bay_requirements_count_check", sql`${table.minimumCount} >= 0`),
    check("wash_model_bay_requirements_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const washModelServiceCompatibilitiesTable = pgTable(
  "wash_model_service_compatibilities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    serviceId: uuid("service_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    vehicleTypeCode: text("vehicle_type_code").notNull()
      .references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_model_service_compatibility_unique").on(table.platformModelCode, table.serviceId, table.vehicleTypeCode),
    index("wash_model_service_compatibility_service_idx").on(table.serviceId, table.status),
    check("wash_model_service_compatibility_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const washModelPricingRulesTable = pgTable(
  "wash_model_pricing_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    ruleCode: text("rule_code").notNull(),
    ruleName: text("rule_name").notNull(),
    calculationMethod: text("calculation_method").notNull(),
    vehicleTypeCode: text("vehicle_type_code").references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    serviceId: uuid("service_id").references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    minimumPrice: integer("minimum_price"),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_model_pricing_rules_model_code_unique").on(table.platformModelCode, table.ruleCode),
    index("wash_model_pricing_rules_scope_idx").on(table.platformModelCode, table.vehicleTypeCode, table.status),
    check(
      "wash_model_pricing_rules_method_check",
      sql`${table.calculationMethod} in ('per_wash', 'per_minute', 'per_program', 'per_vehicle')`,
    ),
    check("wash_model_pricing_rules_minimum_check", sql`${table.minimumPrice} is null or ${table.minimumPrice} >= 0`),
    check("wash_model_pricing_rules_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const washModelWorkflowTemplatesTable = pgTable(
  "wash_model_workflow_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    stepCode: text("step_code").notNull(),
    stepName: text("step_name").notNull(),
    sequence: integer("sequence").notNull(),
    required: boolean("required").notNull().default(true),
    durationMinutes: integer("duration_minutes"),
    instructions: text("instructions").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_model_workflow_template_code_unique").on(table.platformModelCode, table.stepCode),
    index("wash_model_workflow_template_sequence_idx").on(table.platformModelCode, table.sequence),
    check("wash_model_workflow_template_sequence_check", sql`${table.sequence} > 0`),
    check("wash_model_workflow_template_duration_check", sql`${table.durationMinutes} is null or ${table.durationMinutes} > 0`),
    check("wash_model_workflow_template_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const washModelQcTemplatesTable = pgTable(
  "wash_model_qc_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    checkCode: text("check_code").notNull(),
    checkName: text("check_name").notNull(),
    stage: text("stage").notNull(),
    sequence: integer("sequence").notNull(),
    required: boolean("required").notNull().default(true),
    acceptanceCriteria: text("acceptance_criteria").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_model_qc_template_code_unique").on(table.platformModelCode, table.checkCode),
    index("wash_model_qc_template_sequence_idx").on(table.platformModelCode, table.sequence),
    check("wash_model_qc_template_sequence_check", sql`${table.sequence} > 0`),
    check("wash_model_qc_template_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const siteWashModelVehicleTypesTable = pgTable(
  "site_wash_model_vehicle_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id").notNull().references(() => locationWashModelsTable.id, { onDelete: "restrict" }),
    vehicleTypeCode: text("vehicle_type_code").notNull()
      .references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("site_wash_model_vehicle_type_unique").on(table.assignmentId, table.vehicleTypeCode),
    check("site_wash_model_vehicle_type_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const siteBayWashModelsTable = pgTable(
  "site_bay_wash_models",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bayId: uuid("bay_id").notNull().references(() => locationBaysTable.id, { onDelete: "restrict" }),
    assignmentId: uuid("assignment_id").notNull().references(() => locationWashModelsTable.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("site_bay_wash_model_effective_unique").on(table.bayId, table.assignmentId, table.effectiveFrom),
    index("site_bay_wash_models_assignment_idx").on(table.assignmentId, table.status),
    check(
      "site_bay_wash_model_effective_dates_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check("site_bay_wash_models_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const siteWashModelHistoryTable = pgTable(
  "site_wash_model_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id").notNull().references(() => locationWashModelsTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    beforeData: jsonb("before_data").$type<Record<string, unknown> | null>(),
    afterData: jsonb("after_data").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("site_wash_model_history_assignment_created_idx").on(table.assignmentId, table.createdAt),
    index("site_wash_model_history_location_created_idx").on(table.locationId, table.createdAt),
  ],
);

export const franchiseLocationProposalWashModelsTable = pgTable(
  "franchise_location_proposal_wash_models",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    proposalId: uuid("proposal_id").notNull().references(() => franchiseLocationProposalsTable.id, { onDelete: "restrict" }),
    platformModelCode: text("platform_model_code").notNull()
      .references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    washModelId: uuid("wash_model_id").notNull().references(() => washModelsTable.id, { onDelete: "restrict" }),
    approvalStatus: text("approval_status").notNull().default("submitted"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    reviewNotes: text("review_notes").notNull().default(""),
    revisionNumber: integer("revision_number").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("franchise_location_proposal_wash_models_unique").on(table.proposalId, table.platformModelCode),
    index("franchise_location_proposal_wash_models_status_idx").on(table.platformModelCode, table.approvalStatus, table.submittedAt),
    check(
      "franchise_location_proposal_wash_models_status_check",
      sql`${table.approvalStatus} in ('submitted', 'under_review', 'needs_revision', 'approved', 'rejected')`,
    ),
    check("franchise_location_proposal_wash_models_revision_check", sql`${table.revisionNumber} > 0`),
  ],
);

export const insertPartnerWashModelPermissionSchema = createInsertSchema(partnerWashModelPermissionsTable).omit({
  id: true,
  approvedBy: true,
  approvedAt: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWashModelVehicleTypeSchema = createInsertSchema(washModelVehicleTypesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWashModelEquipmentRequirementSchema = createInsertSchema(washModelEquipmentRequirementsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWashModelBayRequirementSchema = createInsertSchema(washModelBayRequirementsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWashModelServiceCompatibilitySchema = createInsertSchema(washModelServiceCompatibilitiesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWashModelPricingRuleSchema = createInsertSchema(washModelPricingRulesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWashModelWorkflowTemplateSchema = createInsertSchema(washModelWorkflowTemplatesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertWashModelQcTemplateSchema = createInsertSchema(washModelQcTemplatesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertSiteWashModelVehicleTypeSchema = createInsertSchema(siteWashModelVehicleTypesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertSiteBayWashModelSchema = createInsertSchema(siteBayWashModelsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertSiteWashModelHistorySchema = createInsertSchema(siteWashModelHistoryTable).omit({
  id: true,
  createdAt: true,
});
export const insertFranchiseLocationProposalWashModelSchema = createInsertSchema(franchiseLocationProposalWashModelsTable).omit({
  id: true,
  approvedBy: true,
  approvedAt: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertPartnerWashModelPermission = z.infer<typeof insertPartnerWashModelPermissionSchema>;
export type InsertWashModelVehicleType = z.infer<typeof insertWashModelVehicleTypeSchema>;
export type InsertWashModelEquipmentRequirement = z.infer<typeof insertWashModelEquipmentRequirementSchema>;
export type InsertWashModelBayRequirement = z.infer<typeof insertWashModelBayRequirementSchema>;
export type InsertWashModelServiceCompatibility = z.infer<typeof insertWashModelServiceCompatibilitySchema>;
export type InsertWashModelPricingRule = z.infer<typeof insertWashModelPricingRuleSchema>;
export type InsertWashModelWorkflowTemplate = z.infer<typeof insertWashModelWorkflowTemplateSchema>;
export type InsertWashModelQcTemplate = z.infer<typeof insertWashModelQcTemplateSchema>;
export type InsertSiteWashModelVehicleType = z.infer<typeof insertSiteWashModelVehicleTypeSchema>;
export type InsertSiteBayWashModel = z.infer<typeof insertSiteBayWashModelSchema>;
export type InsertSiteWashModelHistory = z.infer<typeof insertSiteWashModelHistorySchema>;
export type InsertFranchiseLocationProposalWashModel = z.infer<typeof insertFranchiseLocationProposalWashModelSchema>;

export type PartnerWashModelPermission = typeof partnerWashModelPermissionsTable.$inferSelect;
export type WashModelVehicleType = typeof washModelVehicleTypesTable.$inferSelect;
export type WashModelEquipmentRequirement = typeof washModelEquipmentRequirementsTable.$inferSelect;
export type WashModelBayRequirement = typeof washModelBayRequirementsTable.$inferSelect;
export type WashModelServiceCompatibility = typeof washModelServiceCompatibilitiesTable.$inferSelect;
export type WashModelPricingRule = typeof washModelPricingRulesTable.$inferSelect;
export type WashModelWorkflowTemplate = typeof washModelWorkflowTemplatesTable.$inferSelect;
export type WashModelQcTemplate = typeof washModelQcTemplatesTable.$inferSelect;
export type SiteWashModelVehicleType = typeof siteWashModelVehicleTypesTable.$inferSelect;
export type SiteBayWashModel = typeof siteBayWashModelsTable.$inferSelect;
export type SiteWashModelHistory = typeof siteWashModelHistoryTable.$inferSelect;
export type FranchiseLocationProposalWashModel = typeof franchiseLocationProposalWashModelsTable.$inferSelect;
