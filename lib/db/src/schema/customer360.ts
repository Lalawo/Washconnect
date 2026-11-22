import {
  AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { usersTable } from "./users";
import { vehiclesTable } from "./vehicles";
import { branchesTable } from "./branches";

export const customerBusinessesTable = pgTable(
  "customer_businesses",
  {
    id: serial("id").primaryKey(),
    legalName: text("legal_name").notNull(),
    taxCode: text("tax_code").unique(),
    contactName: text("contact_name").notNull().default(""),
    contactEmail: text("contact_email").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("customer_businesses_status_idx").on(table.status)],
);

export const customerBusinessDepartmentsTable = pgTable(
  "customer_business_departments",
  {
    id: serial("id").primaryKey(),
    businessId: integer("business_id").notNull().references(() => customerBusinessesTable.id, { onDelete: "restrict" }),
    departmentName: text("department_name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_business_department_name_unique").on(table.businessId, table.departmentName),
    index("customer_business_departments_business_idx").on(table.businessId, table.status),
  ],
);

export const customerBusinessMembersTable = pgTable(
  "customer_business_members",
  {
    id: serial("id").primaryKey(),
    businessId: integer("business_id").notNull().references(() => customerBusinessesTable.id, { onDelete: "restrict" }),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
    departmentId: integer("department_id").references(() => customerBusinessDepartmentsTable.id, { onDelete: "set null" }),
    memberRole: text("member_role").notNull().default("driver"),
    status: text("status").notNull().default("active"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_business_member_unique")
      .on(table.businessId, table.customerId, table.memberRole)
      .where(sql`${table.status} = 'active'`),
    index("customer_business_members_customer_idx").on(table.customerId, table.status),
  ],
);

export const customerBusinessLocationsTable = pgTable(
  "customer_business_locations",
  {
    id: serial("id").primaryKey(),
    businessId: integer("business_id").notNull().references(() => customerBusinessesTable.id, { onDelete: "restrict" }),
    locationName: text("location_name").notNull(),
    address: text("address").notNull(),
    contactName: text("contact_name").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    linkedBranchId: integer("linked_branch_id").references(() => branchesTable.id, { onDelete: "set null" }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("customer_business_locations_business_idx").on(table.businessId, table.status),
    index("customer_business_locations_branch_idx").on(table.linkedBranchId),
  ],
);

export const vehicleCustomerLinksTable = pgTable(
  "vehicle_customer_links",
  {
    id: serial("id").primaryKey(),
    vehicleId: integer("vehicle_id").notNull().references(() => vehiclesTable.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
    relationshipType: text("relationship_type").notNull().default("owner"),
    status: text("status").notNull().default("active"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("vehicle_customer_link_unique")
      .on(table.vehicleId, table.customerId, table.relationshipType)
      .where(sql`${table.status} = 'active'`),
    index("vehicle_customer_links_customer_idx").on(table.customerId, table.status),
  ],
);

export const customerBusinessVehiclesTable = pgTable(
  "customer_business_vehicles",
  {
    id: serial("id").primaryKey(),
    businessId: integer("business_id").notNull().references(() => customerBusinessesTable.id, { onDelete: "restrict" }),
    vehicleId: integer("vehicle_id").notNull().references(() => vehiclesTable.id, { onDelete: "restrict" }),
    assignedCustomerId: integer("assigned_customer_id").references(() => usersTable.id, { onDelete: "set null" }),
    locationId: integer("location_id").references(() => customerBusinessLocationsTable.id, { onDelete: "set null" }),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_business_vehicle_active_unique")
      .on(table.vehicleId)
      .where(sql`${table.status} = 'active'`),
    index("customer_business_vehicles_business_idx").on(table.businessId, table.status),
    index("customer_business_vehicles_assigned_idx").on(table.assignedCustomerId, table.status),
  ],
);

export const customerAddressesTable = pgTable(
  "customer_addresses",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
    addressType: text("address_type").notNull(),
    label: text("label").notNull().default(""),
    recipientName: text("recipient_name").notNull().default(""),
    recipientPhone: text("recipient_phone").notNull().default(""),
    addressLine: text("address_line").notNull(),
    ward: text("ward").notNull().default(""),
    district: text("district").notNull().default(""),
    province: text("province").notNull().default(""),
    postalCode: text("postal_code").notNull().default(""),
    country: text("country").notNull().default("Việt Nam"),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("customer_addresses_type_check", sql`${table.addressType} in ('home', 'billing', 'work', 'other')`),
    index("customer_addresses_customer_idx").on(table.customerId, table.addressType),
    uniqueIndex("customer_addresses_default_unique")
      .on(table.customerId, table.addressType)
      .where(sql`${table.isDefault} = true`),
  ],
);

export const customerConsentsTable = pgTable(
  "customer_consents",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
    purpose: text("purpose").notNull(),
    policyVersion: text("policy_version").notNull(),
    decision: text("decision").notNull(),
    source: text("source").notNull(),
    actorId: text("actor_id").notNull(),
    previousConsentId: integer("previous_consent_id")
      .references((): AnyPgColumn => customerConsentsTable.id, { onDelete: "restrict" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("customer_consents_decision_check", sql`${table.decision} in ('granted', 'denied', 'withdrawn')`),
    index("customer_consents_customer_purpose_time_idx").on(table.customerId, table.purpose, table.occurredAt),
    index("customer_consents_previous_idx").on(table.previousConsentId),
  ],
);

export const vehiclePlateHistoryTable = pgTable(
  "vehicle_plate_history",
  {
    id: serial("id").primaryKey(),
    vehicleId: integer("vehicle_id").notNull().references(() => vehiclesTable.id, { onDelete: "cascade" }),
    plateNumber: text("plate_number").notNull(),
    normalizedPlate: text("normalized_plate").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    source: text("source").notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("vehicle_plate_history_version_unique").on(table.vehicleId, table.normalizedPlate, table.effectiveFrom),
    uniqueIndex("vehicle_plate_history_active_unique")
      .on(table.normalizedPlate)
      .where(sql`${table.effectiveTo} is null`),
    index("vehicle_plate_history_lookup_idx").on(table.normalizedPlate, table.effectiveTo),
  ],
);

