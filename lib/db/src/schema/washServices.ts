import { sql } from "drizzle-orm";
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { branchesTable } from "./branches";

export type WashServicePricingRule = {
  vehicleType: "motorcycle" | "car" | "commercial";
  mode: "manual" | "self" | "automatic";
  price: number;
  /** The exact vehicle type. Rules of one class come in catalog order, so the first is the usual type of the class. */
  vehicleTypeCode?: string;
};

export const washServicesTable = pgTable(
  "wash_services",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id").references(() => branchesTable.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    price: numeric("price", { precision: 12, scale: 2 }).notNull().default("0"),
    vehicleTypes: text("vehicle_types").array().notNull().default(sql`ARRAY['car']::text[]`),
    modes: text("modes").array().notNull().default(sql`ARRAY['manual']::text[]`),
    pricingRules: jsonb("pricing_rules").$type<WashServicePricingRule[]>().notNull().default([]),
    salesChannels: text("sales_channels").array().notNull().default(sql`ARRAY['kiosk', 'counter', 'online']::text[]`),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("wash_services_global_code_unique")
      .on(table.code)
      .where(sql`${table.branchId} IS NULL`),
    uniqueIndex("wash_services_branch_code_unique")
      .on(table.branchId, table.code)
      .where(sql`${table.branchId} IS NOT NULL`),
  ],
);

export type WashService = typeof washServicesTable.$inferSelect;
