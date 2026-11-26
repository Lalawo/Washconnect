import { sql } from "drizzle-orm";
import { date, index, integer, numeric, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { servicePackagesTable } from "./packages";

export const servicePackagePriceHistoryTable = pgTable(
  "service_package_price_history",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id").notNull().references(() => servicePackagesTable.id, { onDelete: "restrict" }),
    price: numeric("price", { precision: 18, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("VND"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull().default(sql`CURRENT_DATE`),
    effectiveTo: date("effective_to", { mode: "string" }),
    changeReason: text("change_reason").notNull().default(""),
    changedBy: text("changed_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("service_package_price_history_lookup_idx").on(table.packageId, table.effectiveFrom),
  ],
);

export const insertServicePackagePriceHistorySchema = createInsertSchema(servicePackagePriceHistoryTable).omit({
  id: true,
  createdAt: true,
});

export type InsertServicePackagePriceHistory = z.infer<typeof insertServicePackagePriceHistorySchema>;
export type ServicePackagePriceHistory = typeof servicePackagePriceHistoryTable.$inferSelect;
