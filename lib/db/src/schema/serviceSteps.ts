import { pgTable, text, serial, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const serviceStepsTable = pgTable("service_steps", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nameVi: text("name_vi").notNull(),
  code: text("code").notNull().unique(),
  deviceCode: text("device_code").notNull(),
  pricePerMinute: numeric("price_per_minute", { precision: 10, scale: 2 }).notNull().default("0"),
  sequence: integer("sequence").notNull(),
  icon: text("icon"),
  description: text("description"),
});

export const insertServiceStepSchema = createInsertSchema(serviceStepsTable).omit({ id: true });
export type InsertServiceStep = z.infer<typeof insertServiceStepSchema>;
export type ServiceStep = typeof serviceStepsTable.$inferSelect;
