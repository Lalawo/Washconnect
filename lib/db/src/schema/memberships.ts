import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { sql } from "drizzle-orm";

export const membershipsTable = pgTable("memberships", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().unique(),
  cardNumber: text("card_number"),
  tier: text("tier").notNull().default("bronze"),
  status: text("status").notNull().default("active"),
  points: integer("points").notNull().default(0),
  totalWashes: integer("total_washes").notNull().default(0),
  coveredVehicleTypes: text("covered_vehicle_types").array().notNull().default(sql`ARRAY['motorcycle', 'car', 'commercial']::text[]`),
  coveredModes: text("covered_modes").array().notNull().default(sql`ARRAY['manual', 'self', 'automatic']::text[]`),
  expiryDate: timestamp("expiry_date", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertMembershipSchema = createInsertSchema(membershipsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertMembership = z.infer<typeof insertMembershipSchema>;
export type Membership = typeof membershipsTable.$inferSelect;
