import { pgTable, text, serial, timestamp, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const devicesTable = pgTable("devices", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id").notNull(),
  boxId: integer("box_id"),
  deviceType: text("device_type").notNull(),
  iotTopic: text("iot_topic").notNull(),
  status: text("status").notNull().default("online"),
  lastOnline: timestamp("last_online", { withTimezone: true }),
  pressure: numeric("pressure", { precision: 6, scale: 2 }),
  temperature: numeric("temperature", { precision: 5, scale: 2 }),
  flowRate: numeric("flow_rate", { precision: 6, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertDeviceSchema = createInsertSchema(devicesTable).omit({ id: true, createdAt: true });
export type InsertDevice = z.infer<typeof insertDeviceSchema>;
export type Device = typeof devicesTable.$inferSelect;
