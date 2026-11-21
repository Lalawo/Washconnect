import {
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { branchesTable } from "./branches";
import { customerBusinessesTable, customerBusinessLocationsTable } from "./customer360";
import { usersTable } from "./users";
import { vehiclesTable } from "./vehicles";

export const loyaltyProgramsTable = pgTable(
  "loyalty_programs",
  {
    id: serial("id").primaryKey(),
    programCode: text("program_code").notNull().unique(),
    programName: text("program_name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("draft"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("loyalty_programs_status_idx").on(table.status)],
);

export const servicePackagesTable = pgTable(
  "service_packages",
  {
    id: serial("id").primaryKey(),
    programId: integer("program_id").references(() => loyaltyProgramsTable.id, { onDelete: "restrict" }),
    packageCode: text("package_code").notNull().unique(),
    packageName: text("package_name").notNull(),
    description: text("description").notNull().default(""),
    price: numeric("price", { precision: 15, scale: 2 }).notNull().default("0"),
    includedUses: integer("included_uses").notNull(),
    validDays: integer("valid_days"),
    coveredVehicleTypes: text("covered_vehicle_types").array().notNull().default(["motorcycle", "car", "commercial"]),
    coveredModes: text("covered_modes").array().notNull().default(["manual", "self", "automatic"]),
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("service_packages_status_idx").on(table.status)],
);

export const servicePackageBranchesTable = pgTable(
  "service_package_branches",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id").notNull().references(() => servicePackagesTable.id, { onDelete: "cascade" }),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("service_package_branch_unique").on(table.packageId, table.branchId),
    index("service_package_branches_branch_idx").on(table.branchId),
  ],
);

export const customerPackageEntitlementsTable = pgTable(
  "customer_package_entitlements",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
    businessId: integer("business_id").references(() => customerBusinessesTable.id, { onDelete: "restrict" }),
    vehicleId: integer("vehicle_id").references(() => vehiclesTable.id, { onDelete: "restrict" }),
    businessLocationId: integer("business_location_id").references(() => customerBusinessLocationsTable.id, { onDelete: "set null" }),
    packageId: integer("package_id").notNull().references(() => servicePackagesTable.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    totalUses: integer("total_uses").notNull(),
    remainingUses: integer("remaining_uses").notNull(),
    reservedUses: integer("reserved_uses").notNull().default(0),
    coveredVehicleTypes: text("covered_vehicle_types").array().notNull().default(["motorcycle", "car", "commercial"]),
    coveredModes: text("covered_modes").array().notNull().default(["manual", "self", "automatic"]),
    branchIds: integer("branch_ids").array().notNull().default([]),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    issueKey: text("issue_key").notNull().unique(),
    voucherCode: text("voucher_code"),
  },
  (table) => [
    index("customer_package_entitlements_customer_idx").on(table.customerId, table.status),
    index("customer_package_entitlements_package_idx").on(table.packageId),
  ],
);

export const packageLedgerTable = pgTable(
  "package_ledger",
  {
    id: serial("id").primaryKey(),
    entitlementId: integer("entitlement_id").notNull().references(() => customerPackageEntitlementsTable.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    remainingDelta: integer("remaining_delta").notNull(),
    reservedDelta: integer("reserved_delta").notNull().default(0),
    remainingAfter: integer("remaining_after").notNull(),
    reservedAfter: integer("reserved_after").notNull(),
    visitId: integer("visit_id"),
    branchId: integer("branch_id").references(() => branchesTable.id, { onDelete: "set null" }),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    actorId: text("actor_id"),
    reason: text("reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("package_ledger_entitlement_idx").on(table.entitlementId, table.createdAt),
    index("package_ledger_visit_idx").on(table.visitId),
  ],
);

export const packageVouchersTable = pgTable(
  "package_vouchers",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    packageId: integer("package_id").notNull().references(() => servicePackagesTable.id, { onDelete: "restrict" }),
    maxRedemptions: integer("max_redemptions"),
    redeemedCount: integer("redeemed_count").notNull().default(0),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("package_vouchers_status_idx").on(table.status, table.expiresAt)],
);

export const packageVoucherRedemptionsTable = pgTable(
  "package_voucher_redemptions",
  {
    id: serial("id").primaryKey(),
    voucherId: integer("voucher_id").notNull().references(() => packageVouchersTable.id, { onDelete: "restrict" }),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
    entitlementId: integer("entitlement_id").notNull().references(() => customerPackageEntitlementsTable.id, { onDelete: "restrict" }),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("package_voucher_customer_unique").on(table.voucherId, table.customerId)],
);

export const membershipBenefitsTable = pgTable(
  "membership_benefits",
  {
    id: serial("id").primaryKey(),
    tier: text("tier").notNull(),
    benefitCode: text("benefit_code").notNull(),
    benefitName: text("benefit_name").notNull(),
    description: text("description").notNull().default(""),
    benefitType: text("benefit_type").notNull().default("text"),
    value: numeric("value", { precision: 12, scale: 2 }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("membership_benefit_tier_code_unique").on(table.tier, table.benefitCode),
    index("membership_benefits_tier_idx").on(table.tier, table.status),
  ],
);
