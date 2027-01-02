import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./branches";
import { customerPackageEntitlementsTable } from "./packages";
import { membershipsTable } from "./memberships";
import { vehicleTypesTable } from "./platformMasters";
import { usersTable } from "./users";
import { vehiclesTable } from "./vehicles";
import { locationsTable } from "./tenancy";
import { anprEventsTable } from "./vehicleRecognition";

export type WashOrderServiceSnapshot = {
  id: string;
  name: string;
  price: number;
};

export const washVisitsTable = pgTable(
  "wash_visits",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull().unique(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branchesTable.id),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    anprEventId: uuid("anpr_event_id"),
    plateNumber: text("plate_number").notNull(),
    detectedPlate: text("detected_plate"),
    confidence: integer("confidence").notNull().default(100),
    lane: text("lane").notNull(),
    vehicleType: text("vehicle_type").notNull(),
    /** Exact catalog type behind the vehicle class above. Empty when nobody chose one. */
    vehicleTypeCode: text("vehicle_type_code").references(() => vehicleTypesTable.typeCode, { onDelete: "restrict" }),
    customerName: text("customer_name").notNull(),
    customerKind: text("customer_kind").notNull(),
    customerId: integer("customer_id").references(() => usersTable.id, { onDelete: "set null" }),
    vehicleId: integer("vehicle_id").references(() => vehiclesTable.id, { onDelete: "set null" }),
    washMode: text("wash_mode").notNull(),
    status: text("status").notNull().default("waiting"),
    handoverConfirmed: boolean("handover_confirmed").notNull().default(false),
    reworkCount: integer("rework_count").notNull().default(0),
    arrivedAt: timestamp("arrived_at", { withTimezone: true }).notNull().defaultNow(),
    exitedAt: timestamp("exited_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("wash_visits_branch_status_idx").on(table.branchId, table.status),
    uniqueIndex("wash_visits_id_location_unique").on(table.id, table.locationId),
    uniqueIndex("wash_visits_anpr_event_unique").on(table.anprEventId).where(sql`${table.anprEventId} is not null`),
    foreignKey({
      columns: [table.anprEventId, table.locationId],
      foreignColumns: [anprEventsTable.id, anprEventsTable.locationId],
      name: "wash_visits_anpr_event_location_fk",
    }).onDelete("restrict"),
    check(
      "wash_visits_anpr_event_location_check",
      sql`${table.anprEventId} is null or ${table.locationId} is not null`,
    ),
    uniqueIndex("wash_visits_open_plate_unique")
      .on(sql`regexp_replace(upper(${table.plateNumber}), '[^A-Z0-9]', '', 'g')`)
      .where(sql`${table.exitedAt} IS NULL`),
  ],
);

/** The promotion as it was when the order was made. */
export type OrderDiscountSnapshot = { promotionId: string; code: string; name: string; voucherCode: string | null };

export const washOrdersTable = pgTable(
  "wash_orders",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull().unique(),
    visitId: integer("visit_id")
      .notNull()
      .references(() => washVisitsTable.id),
    membershipId: integer("membership_id").references(() => membershipsTable.id),
    customerPackageId: integer("customer_package_id").references(() => customerPackageEntitlementsTable.id),
    services: jsonb("services")
      .$type<WashOrderServiceSnapshot[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** What the customer pays. Listed prices stay in `services`; `discount` says what was taken off and why. */
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 }).notNull().default("0"),
    discountAmount: numeric("discount_amount", { precision: 12, scale: 2 }).notNull().default("0"),
    discount: jsonb("discount").$type<OrderDiscountSnapshot>(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
    paymentMethod: text("payment_method").notNull(),
    paymentStatus: text("payment_status").notNull().default("unpaid"),
    packageHeld: boolean("package_held").notNull().default(false),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("wash_orders_visit_unique").on(table.visitId),
    index("wash_orders_created_idx").on(table.createdAt),
    check("wash_orders_discount_check", sql`${table.discountAmount} >= 0`),
  ],
);

export const washVisitEventsTable = pgTable(
  "wash_visit_events",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id")
      .notNull()
      .references(() => washVisitsTable.id),
    eventType: text("event_type").notNull(),
    message: text("message").notNull(),
    actorId: text("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("wash_visit_events_visit_created_idx").on(table.visitId, table.createdAt)],
);

export const insertWashVisitSchema = createInsertSchema(washVisitsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWashVisit = z.infer<typeof insertWashVisitSchema>;
export type WashVisit = typeof washVisitsTable.$inferSelect;
export type WashOrder = typeof washOrdersTable.$inferSelect;
export type WashVisitEvent = typeof washVisitEventsTable.$inferSelect;
