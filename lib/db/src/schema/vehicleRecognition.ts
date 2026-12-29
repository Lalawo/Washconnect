import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import { locationLanesTable } from "./locationMaster";
import { locationsTable } from "./tenancy";
import { vehiclesTable } from "./vehicles";

export type RecognitionPayload = {
  adapterLabel: string;
  demoOnly: boolean;
  input?: Record<string, unknown>;
  /** Base64 JPEG of the car, kept only for the newest read of each camera. */
  photo?: string;
};

export const anprEventsTable = pgTable(
  "anpr_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    laneId: uuid("lane_id"),
    source: text("source").notNull(),
    externalEventId: text("external_event_id").notNull(),
    rawPlate: text("raw_plate").notNull(),
    normalizedPlate: text("normalized_plate").notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
    processingStatus: text("processing_status").notNull().default("review_required"),
    receivedBy: uuid("received_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb("payload").$type<RecognitionPayload>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("anpr_events_location_source_external_unique")
      .on(table.locationId, table.source, table.externalEventId),
    uniqueIndex("anpr_events_id_location_unique").on(table.id, table.locationId),
    foreignKey({
      columns: [table.laneId, table.locationId],
      foreignColumns: [locationLanesTable.id, locationLanesTable.locationId],
      name: "anpr_events_lane_location_fk",
    }).onDelete("restrict"),
    index("anpr_events_location_status_captured_idx")
      .on(table.locationId, table.processingStatus, table.capturedAt),
    check("anpr_events_source_check", sql`${table.source} in ('demo', 'manual', 'provider')`),
    check(
      "anpr_events_processing_status_check",
      sql`${table.processingStatus} in ('review_required', 'accepted', 'rejected')`,
    ),
    check("anpr_events_raw_plate_check", sql`length(trim(${table.rawPlate})) between 2 and 20`),
    check("anpr_events_normalized_plate_check", sql`length(trim(${table.normalizedPlate})) between 2 and 20`),
  ],
);

export const vehicleRecognitionResultsTable = pgTable(
  "vehicle_recognition_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull(),
    locationId: uuid("location_id").notNull(),
    providerCode: text("provider_code").notNull(),
    providerLabel: text("provider_label").notNull(),
    recognizedPlate: text("recognized_plate").notNull(),
    normalizedPlate: text("normalized_plate").notNull(),
    confidence: integer("confidence").notNull(),
    candidateVehicleId: integer("candidate_vehicle_id").references(() => vehiclesTable.id, { onDelete: "set null" }),
    resultPayload: jsonb("result_payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("vehicle_recognition_results_id_event_location_unique")
      .on(table.id, table.eventId, table.locationId),
    index("vehicle_recognition_results_event_created_idx").on(table.eventId, table.createdAt),
    foreignKey({
      columns: [table.eventId, table.locationId],
      foreignColumns: [anprEventsTable.id, anprEventsTable.locationId],
      name: "vehicle_recognition_results_event_location_fk",
    }).onDelete("restrict"),
    check("vehicle_recognition_results_confidence_check", sql`${table.confidence} between 0 and 100`),
    check(
      "vehicle_recognition_results_plate_check",
      sql`length(trim(${table.normalizedPlate})) between 2 and 20`,
    ),
  ],
);

export const anprReviewDecisionsTable = pgTable(
  "anpr_review_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull().unique().references(() => anprEventsTable.id, { onDelete: "restrict" }),
    resultId: uuid("result_id").notNull(),
    locationId: uuid("location_id").notNull(),
    decision: text("decision").notNull(),
    acceptedPlate: text("accepted_plate"),
    reason: text("reason").notNull().default(""),
    masterUpdateConfirmed: boolean("master_update_confirmed").notNull().default(false),
    masterVehicleId: integer("master_vehicle_id").references(() => vehiclesTable.id, { onDelete: "set null" }),
    actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("anpr_review_decisions_id_event_location_unique").on(table.id, table.eventId, table.locationId),
    foreignKey({
      columns: [table.eventId, table.locationId],
      foreignColumns: [anprEventsTable.id, anprEventsTable.locationId],
      name: "anpr_review_decisions_event_location_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.resultId, table.eventId, table.locationId],
      foreignColumns: [
        vehicleRecognitionResultsTable.id,
        vehicleRecognitionResultsTable.eventId,
        vehicleRecognitionResultsTable.locationId,
      ],
      name: "anpr_review_decisions_result_event_location_fk",
    }).onDelete("restrict"),
    check("anpr_review_decisions_decision_check", sql`${table.decision} in ('accepted', 'rejected')`),
    check(
      "anpr_review_decisions_plate_check",
      sql`${table.decision} = 'rejected' or (${table.acceptedPlate} is not null and length(trim(${table.acceptedPlate})) between 2 and 20)`,
    ),
    check(
      "anpr_review_decisions_rejection_reason_check",
      sql`${table.decision} <> 'rejected' or length(trim(${table.reason})) > 0`,
    ),
    check(
      "anpr_review_decisions_master_confirmation_check",
      sql`${table.masterUpdateConfirmed} = false or (${table.decision} = 'accepted' and ${table.masterVehicleId} is not null and length(trim(${table.reason})) > 0)`,
    ),
  ],
);

export const insertAnprEventSchema = createInsertSchema(anprEventsTable).omit({
  id: true,
  receivedAt: true,
  createdAt: true,
});
export type InsertAnprEvent = z.infer<typeof insertAnprEventSchema>;
export type AnprEvent = typeof anprEventsTable.$inferSelect;
export type VehicleRecognitionResult = typeof vehicleRecognitionResultsTable.$inferSelect;
export type AnprReviewDecision = typeof anprReviewDecisionsTable.$inferSelect;
