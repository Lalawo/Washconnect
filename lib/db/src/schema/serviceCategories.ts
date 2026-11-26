import { sql } from "drizzle-orm";
import {
  check,
  type AnyPgColumn,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const serviceCategoriesTable = pgTable(
  "service_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    categoryCode: text("category_code").notNull().unique(),
    categoryName: text("category_name").notNull(),
    description: text("description").notNull().default(""),
    parentId: uuid("parent_id").references((): AnyPgColumn => serviceCategoriesTable.id, { onDelete: "restrict" }),
    sortOrder: integer("sort_order").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("service_categories_parent_name_unique").on(table.parentId, table.categoryName),
    index("service_categories_status_order_idx").on(table.status, table.sortOrder),
    check("service_categories_status_check", sql`${table.status} in ('active', 'suspended')`),
    check("service_categories_sort_order_check", sql`${table.sortOrder} >= 0`),
  ],
);

export const insertServiceCategorySchema = createInsertSchema(serviceCategoriesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertServiceCategory = z.infer<typeof insertServiceCategorySchema>;
export type ServiceCategory = typeof serviceCategoriesTable.$inferSelect;
