import { pgTable, text, serial, timestamp, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const washSessionsTable = pgTable("wash_sessions", {
  id: serial("id").primaryKey(),
  boxId: integer("box_id").notNull(),
  boxCode: text("box_code").notNull(),
  userId: integer("user_id"),
  plateNumber: text("plate_number"),
  status: text("status").notNull().default("active"),
  currentMode: text("current_mode"),
  startTime: timestamp("start_time", { withTimezone: true }).notNull().defaultNow(),
  endTime: timestamp("end_time", { withTimezone: true }),
  durationSeconds: integer("duration_seconds").notNull().default(0),
  totalAmount: numeric("total_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  remainingBalance: numeric("remaining_balance", { precision: 15, scale: 2 }).notNull().default("0"),
  pressure: numeric("pressure", { precision: 6, scale: 2 }),
  waterTemp: numeric("water_temp", { precision: 5, scale: 2 }),
  waterFlow: numeric("water_flow", { precision: 6, scale: 2 }),
  chemicalLevel: numeric("chemical_level", { precision: 5, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertWashSessionSchema = createInsertSchema(washSessionsTable).omit({ id: true, createdAt: true });
export type InsertWashSession = z.infer<typeof insertWashSessionSchema>;
export type WashSession = typeof washSessionsTable.$inferSelect;
