import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, numeric, pgTable, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import { locationsTable } from "./tenancy";
import { partnerPackageAssignmentsTable } from "./partnerPackageAssignments";

export const sitePackageAssignmentsTable = pgTable(
  "site_package_assignments",
  {
    id: serial("id").primaryKey(),
    partnerAssignmentId: integer("partner_assignment_id").notNull().references(() => partnerPackageAssignmentsTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    salesEnabled: boolean("sales_enabled").notNull().default(false),
    redemptionEnabled: boolean("redemption_enabled").notNull().default(false),
    sellingPriceOverride: numeric("selling_price_override", { precision: 18, scale: 2 }),
    status: text("status").notNull().default("draft"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    submittedBy: uuid("submitted_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedBy: uuid("approved_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    reviewReason: text("review_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("site_package_assignments_effective_unique").on(table.partnerAssignmentId, table.locationId, table.effectiveFrom),
    index("site_package_assignments_location_status_idx").on(table.locationId, table.status),
    check("site_package_assignments_status_check", sql`${table.status} in ('draft', 'submitted', 'under_review', 'needs_revision', 'approved', 'active', 'suspended', 'rejected', 'expired')`),
    check("site_package_assignments_permission_check", sql`${table.salesEnabled} or ${table.redemptionEnabled}`),
    check("site_package_assignments_price_check", sql`${table.sellingPriceOverride} is null or ${table.sellingPriceOverride} >= 0`),
    check("site_package_assignments_date_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const insertSitePackageAssignmentSchema = createInsertSchema(sitePackageAssignmentsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSitePackageAssignment = z.infer<typeof insertSitePackageAssignmentSchema>;
export type SitePackageAssignment = typeof sitePackageAssignmentsTable.$inferSelect;
