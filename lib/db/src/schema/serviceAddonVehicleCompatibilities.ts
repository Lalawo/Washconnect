import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { vehicleTypesTable } from "./platformMasters";
import { serviceAddonsTable } from "./serviceAddons";

export const serviceAddonVehicleCompatibilitiesTable = pgTable(
  "service_addon_vehicle_compatibilities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    addonId: uuid("addon_id").notNull().references(() => serviceAddonsTable.id, { onDelete: "restrict" }),
    vehicleTypeCode: text("vehicle_type_code").notNull().references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("service_addon_vehicle_compatibilities_unique").on(table.addonId, table.vehicleTypeCode),
    index("service_addon_vehicle_compatibilities_type_idx").on(table.vehicleTypeCode),
  ],
);

export const insertServiceAddonVehicleCompatibilitySchema = createInsertSchema(serviceAddonVehicleCompatibilitiesTable).omit({
  id: true,
  createdAt: true,
});

export type InsertServiceAddonVehicleCompatibility = z.infer<typeof insertServiceAddonVehicleCompatibilitySchema>;
export type ServiceAddonVehicleCompatibility = typeof serviceAddonVehicleCompatibilitiesTable.$inferSelect;
