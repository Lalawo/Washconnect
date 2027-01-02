import { sql } from "drizzle-orm";
import { boolean, check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { partnerTypesTable } from "./platformMasters";

/** The three ways WashConnect grows. Each one maps to exactly one existing partner type. */
export const businessModelsTable = pgTable(
  "business_models",
  {
    code: text("code").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    partnerTypeCode: text("partner_type_code").notNull().unique()
      .references(() => partnerTypesTable.typeCode, { onDelete: "restrict" }),
    requiresContract: boolean("requires_contract").notNull().default(true),
    status: text("status").notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check("business_models_code_check", sql`${table.code} ~ '^BM[0-9]{2}$'`),
    check("business_models_status_check", sql`${table.status} in ('active', 'suspended')`),
  ],
);

export type BusinessModel = typeof businessModelsTable.$inferSelect;
