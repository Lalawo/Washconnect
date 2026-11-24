import { pgTable, text, serial, timestamp, numeric, integer, uniqueIndex, AnyPgColumn, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  clerkUserId: text("clerk_user_id"),
  name: text("name").notNull(),
  phone: text("phone").notNull().unique(),
  email: text("email"),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("customer"),
  customerType: text("customer_type").notNull().default("individual"),
  membershipTier: text("membership_tier").notNull().default("bronze"),
  walletBalance: numeric("wallet_balance", { precision: 15, scale: 2 }).notNull().default("0"),
  points: integer("points").notNull().default(0),
  mergedIntoCustomerId: integer("merged_into_customer_id")
    .references((): AnyPgColumn => usersTable.id, { onDelete: "restrict" }),
  mergedAt: timestamp("merged_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("users_clerk_user_id_unique").on(table.clerkUserId),
  check("users_cannot_merge_into_self", sql`${table.mergedIntoCustomerId} is null or ${table.mergedIntoCustomerId} <> ${table.id}`),
]);

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
