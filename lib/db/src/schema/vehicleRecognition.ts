import { index, integer, jsonb, numeric, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { branchesTable } from "./branches";
import { usersTable } from "./users";
import { vehiclesTable } from "./vehicles";

export type VehicleRecognitionRawResults = {
  anpr?: Record<string, unknown>;
  vision?: Record<string, unknown>;
};

export const vehicleRecognitionEventsTable = pgTable(
  "vehicle_recognition_events",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id").references(() => branchesTable.id, { onDelete: "set null" }),
    vehicleId: integer("vehicle_id").references(() => vehiclesTable.id, { onDelete: "set null" }),
    cameraId: text("camera_id").notNull(),
    source: text("source").notNull().default("manual"),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),
    snapshotUrl: text("snapshot_url"),

    // Keep ANPR and vision output separate so either engine can be replaced independently.
    plateNumber: text("plate_number"),
    plateConfidence: numeric("plate_confidence", { precision: 5, scale: 2 }),
    vehicleCategory: text("vehicle_category"),
    vehicleType: text("vehicle_type"),
    vehicleColor: text("vehicle_color"),
    vehicleBrand: text("vehicle_brand"),
    vehicleModel: text("vehicle_model"),
    vehicleConfidence: numeric("vehicle_confidence", { precision: 5, scale: 2 }),
    anprEngine: text("anpr_engine"),
    visionEngine: text("vision_engine"),
    rawResults: jsonb("raw_results").$type<VehicleRecognitionRawResults>(),

    confidenceBand: text("confidence_band").notNull().default("unknown"),
    reviewStatus: text("review_status").notNull().default("needs_review"),
    confirmedPlateNumber: text("confirmed_plate_number"),
    confirmedVehicleCategory: text("confirmed_vehicle_category"),
    confirmedVehicleType: text("confirmed_vehicle_type"),
    confirmedVehicleColor: text("confirmed_vehicle_color"),
    confirmedVehicleBrand: text("confirmed_vehicle_brand"),
    confirmedVehicleModel: text("confirmed_vehicle_model"),
    reviewedBy: integer("reviewed_by").references(() => usersTable.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("vehicle_recognition_branch_captured_idx").on(table.branchId, table.capturedAt),
    index("vehicle_recognition_status_captured_idx").on(table.reviewStatus, table.capturedAt),
    index("vehicle_recognition_plate_idx").on(table.plateNumber),
  ],
);

export type VehicleRecognitionEvent = typeof vehicleRecognitionEventsTable.$inferSelect;
