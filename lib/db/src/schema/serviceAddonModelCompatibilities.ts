import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { platformWashModelsTable } from "./platformMasters";
import { serviceAddonsTable } from "./serviceAddons";

export const serviceAddonModelCompatibilitiesTable = pgTable(
  "service_addon_model_compatibilities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    addonId: uuid("addon_id").notNull().references(() => serviceAddonsTable.id, { onDelete: "restrict" }),
    platformModelCode: text("platform_model_code").notNull().references(() => platformWashModelsTable.modelCode, { onDelete: "restrict" }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("service_addon_model_compatibilities_unique").on(table.addonId, table.platformModelCode),
    index("service_addon_model_compatibilities_model_idx").on(table.platformModelCode),
  ],
);

export const insertServiceAddonModelCompatibilitySchema = createInsertSchema(serviceAddonModelCompatibilitiesTable).omit({
  id: true,
  createdAt: true,
});

export type InsertServiceAddonModelCompatibility = z.infer<typeof insertServiceAddonModelCompatibilitySchema>;
export type ServiceAddonModelCompatibility = typeof serviceAddonModelCompatibilitiesTable.$inferSelect;
