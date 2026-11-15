import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./branches";

export const washBoxesTable = pgTable("wash_boxes", {
  id: serial("id").primaryKey(),
  boxCode: text("box_code").notNull(),
  branchId: integer("branch_id").notNull().references(() => branchesTable.id),
  boxType: text("box_type").notNull().default("unclassified"),
  status: text("status").notNull().default("available"),
  currentSessionId: integer("current_session_id"),
  currentMode: text("current_mode"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertWashBoxSchema = createInsertSchema(washBoxesTable).omit({ id: true, updatedAt: true });
export type InsertWashBox = z.infer<typeof insertWashBoxSchema>;
export type WashBox = typeof washBoxesTable.$inferSelect;
