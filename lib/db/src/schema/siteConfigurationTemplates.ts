import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { locationsTable } from "./tenancy";

export type SiteConfigurationTemplateSnapshot = {
  washModels: Array<{
    modelCode: string;
    enabled: boolean;
    effectiveFrom: string;
    effectiveTo: string | null;
    status: "active" | "suspended";
  }>;
  modelVehicleTypes: Array<{
    modelCode: string;
    vehicleTypeCodes: string[];
  }>;
  operatingHours: Array<{
    dayOfWeek: number;
    opensAt: string | null;
    closesAt: string | null;
    isClosed: boolean;
    effectiveFrom: string;
    effectiveTo: string | null;
    status: "active" | "suspended";
  }>;
  zones: Array<{
    zoneCode: string;
    zoneName: string;
    zoneType: string;
    status: "active" | "suspended";
  }>;
  lanes: Array<{
    laneCode: string;
    laneName: string;
    direction: "entry" | "exit" | "both";
    status: "active" | "suspended" | "maintenance";
  }>;
  bays: Array<{
    zoneCode: string;
    bayCode: string;
    bayName: string;
    bayType: "MANUAL_BAY" | "SELF_SERVICE_BAY" | "AUTOMATIC_BAY" | "WAITING_BAY" | "DETAILING_BAY";
    washModelCode: string | null;
    status: "active" | "suspended" | "maintenance";
  }>;
  serviceAssignments: Array<{
    catalogCode: string;
    enabled: boolean;
    effectiveFrom: string;
    effectiveTo: string | null;
    status: "active" | "suspended";
  }>;
};

export const siteConfigurationTemplatesTable = pgTable(
  "site_configuration_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateCode: text("template_code").notNull(),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    configuration: jsonb("configuration").$type<SiteConfigurationTemplateSnapshot>().notNull(),
    status: text("status").notNull().default("active"),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("site_configuration_templates_code_version_unique").on(table.templateCode, table.version),
    index("site_configuration_templates_status_created_idx").on(table.status, table.createdAt),
    check("site_configuration_templates_version_check", sql`${table.version} > 0`),
    check("site_configuration_templates_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export const siteConfigurationTemplateApplicationsTable = pgTable(
  "site_configuration_template_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateId: uuid("template_id").notNull().references(() => siteConfigurationTemplatesTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    appliedBy: uuid("applied_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("site_configuration_template_applications_location_idx").on(table.locationId, table.appliedAt),
    index("site_configuration_template_applications_template_idx").on(table.templateId, table.appliedAt),
  ],
);

export const siteSetupProgressTable = pgTable(
  "site_setup_progress",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().unique().references(() => locationsTable.id, { onDelete: "restrict" }),
    currentStep: integer("current_step").notNull().default(1),
    updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("site_setup_progress_step_check", sql`${table.currentStep} between 1 and 10`),
  ],
);
