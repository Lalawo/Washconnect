import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import { servicePackagesTable } from "./packages";
import { partnersTable } from "./tenancy";

export const partnerPackageAssignmentsTable = pgTable(
  "partner_package_assignments",
  {
    id: serial("id").primaryKey(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    packageId: integer("package_id").notNull().references(() => servicePackagesTable.id, { onDelete: "restrict" }),
    salesEnabled: boolean("sales_enabled").notNull().default(false),
    redemptionEnabled: boolean("redemption_enabled").notNull().default(false),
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
    uniqueIndex("partner_package_assignments_effective_unique").on(table.partnerId, table.packageId, table.effectiveFrom),
    index("partner_package_assignments_package_status_idx").on(table.packageId, table.status),
    index("partner_package_assignments_partner_status_idx").on(table.partnerId, table.status),
    check("partner_package_assignments_status_check", sql`${table.status} in ('draft', 'submitted', 'under_review', 'needs_revision', 'approved', 'active', 'suspended', 'rejected', 'expired')`),
    check("partner_package_assignments_permission_check", sql`${table.salesEnabled} or ${table.redemptionEnabled}`),
    check("partner_package_assignments_date_check", sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`),
  ],
);

export const insertPartnerPackageAssignmentSchema = createInsertSchema(partnerPackageAssignmentsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertPartnerPackageAssignment = z.infer<typeof insertPartnerPackageAssignmentSchema>;
export type PartnerPackageAssignment = typeof partnerPackageAssignmentsTable.$inferSelect;
