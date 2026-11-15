import { boolean, integer, numeric, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { branchesTable } from "./branches";
import { usersTable } from "./users";

export const vehicleRecognitionSettingsTable = pgTable("vehicle_recognition_settings", {
  branchId: integer("branch_id").primaryKey().references(() => branchesTable.id, { onDelete: "cascade" }),
  highConfidenceThreshold: numeric("high_confidence_threshold", { precision: 5, scale: 2 }).notNull().default("95"),
  mediumConfidenceThreshold: numeric("medium_confidence_threshold", { precision: 5, scale: 2 }).notNull().default("80"),
  isCalibrated: boolean("is_calibrated").notNull().default(false),
  calibrationNotes: text("calibration_notes"),
  autoConfirmEnabled: boolean("auto_confirm_enabled").notNull().default(false),
  updatedBy: integer("updated_by").references(() => usersTable.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type VehicleRecognitionSettings = typeof vehicleRecognitionSettingsTable.$inferSelect;
