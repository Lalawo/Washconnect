import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { serviceAddonsTable } from "./serviceAddons";
import { serviceCatalogItemsTable } from "./locationServices";

export const serviceAddonCompatibilitiesTable = pgTable(
  "service_addon_compatibilities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    addonId: uuid("addon_id").notNull().references(() => serviceAddonsTable.id, { onDelete: "restrict" }),
    serviceId: uuid("service_id").notNull().references(() => serviceCatalogItemsTable.id, { onDelete: "restrict" }),
    rule: text("rule").notNull().default("allowed"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("service_addon_compatibilities_pair_unique").on(table.addonId, table.serviceId),
    index("service_addon_compatibilities_service_idx").on(table.serviceId),
    check("service_addon_compatibilities_rule_check", sql`${table.rule} in ('allowed', 'excluded')`),
  ],
);

export const insertServiceAddonCompatibilitySchema = createInsertSchema(serviceAddonCompatibilitiesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertServiceAddonCompatibility = z.infer<typeof insertServiceAddonCompatibilitySchema>;
export type ServiceAddonCompatibility = typeof serviceAddonCompatibilitiesTable.$inferSelect;
