import { index, pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { vehicleTypesTable } from "./platformMasters";

export const vehiclesTable = pgTable(
  "vehicles",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id").notNull(),
    plateNumber: text("plate_number").notNull(),
    vehicleType: text("vehicle_type").notNull().default("motorcycle"),
    canonicalVehicleTypeCode: text("canonical_vehicle_type_code")
      .references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    brand: text("brand"),
    model: text("model"),
    color: text("color"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("vehicles_canonical_type_idx").on(table.canonicalVehicleTypeCode),
  ],
);

export const insertVehicleSchema = createInsertSchema(vehiclesTable).omit({ id: true, createdAt: true });
export type InsertVehicle = z.infer<typeof insertVehicleSchema>;
export type Vehicle = typeof vehiclesTable.$inferSelect;
