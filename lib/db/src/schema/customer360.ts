import {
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

export const customerBusinessMembersTable = pgTable(
  "customer_business_members",
  {
    id: serial("id").primaryKey(),
    businessId: integer("business_id").notNull().references(() => customerBusinessesTable.id, { onDelete: "restrict" }),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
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

