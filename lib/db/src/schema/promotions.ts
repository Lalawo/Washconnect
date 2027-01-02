import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { partnersTable } from "./tenancy";
import { usersTable } from "./users";
import { washOrdersTable } from "./washVisits";

/**
 * A discount on a wash order. It lowers the total, never the price of a service: the order keeps the listed prices and
 * the discount beside each other. An empty list means no limit on that side. A partner's promotion counts at its own
 * stations only and sells once the platform has switched it on.
 */
export const promotionsTable = pgTable("promotions", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
  discountType: text("discount_type").notNull(),
  discountValue: numeric("discount_value", { precision: 12, scale: 2 }).notNull(),
  maxDiscount: numeric("max_discount", { precision: 12, scale: 2 }),
  minOrderAmount: numeric("min_order_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  serviceCodes: jsonb("service_codes").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  vehicleTypeCodes: jsonb("vehicle_type_codes").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  locationIds: jsonb("location_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  salesChannels: jsonb("sales_channels").$type<Array<"counter" | "kiosk">>().notNull().default(sql`'["counter","kiosk"]'::jsonb`),
  requiresVoucher: boolean("requires_voucher").notNull().default(false),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  usageLimit: integer("usage_limit"),
  perVehicleLimit: integer("per_vehicle_limit"),
  status: text("status").notNull().default("draft"),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("promotions_discount_check", sql`${table.discountType} in ('percent', 'fixed') and ${table.discountValue} > 0 and (${table.discountType} = 'fixed' or ${table.discountValue} <= 100)`),
  check("promotions_limits_check", sql`${table.minOrderAmount} >= 0 and (${table.maxDiscount} is null or ${table.maxDiscount} > 0) and (${table.usageLimit} is null or ${table.usageLimit} > 0) and (${table.perVehicleLimit} is null or ${table.perVehicleLimit} > 0)`),
  check("promotions_period_check", sql`${table.endsAt} is null or ${table.endsAt} > ${table.startsAt}`),
  check("promotions_status_check", sql`${table.status} in ('draft', 'active', 'paused', 'ended')`),
  index("promotions_status_period_idx").on(table.status, table.startsAt, table.endsAt),
  index("promotions_partner_idx").on(table.partnerId),
]);

/** A code that opens a promotion for whoever holds it. Package vouchers (package_vouchers) hand out a package and stay separate. */
export const promotionVouchersTable = pgTable("promotion_vouchers", {
  id: uuid("id").primaryKey().defaultRandom(),
  promotionId: uuid("promotion_id").notNull().references(() => promotionsTable.id, { onDelete: "restrict" }),
  code: text("code").notNull().unique(),
  maxRedemptions: integer("max_redemptions").default(1),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  status: text("status").notNull().default("active"),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("promotion_vouchers_status_check", sql`${table.status} in ('active', 'revoked')`),
  check("promotion_vouchers_limit_check", sql`${table.maxRedemptions} is null or ${table.maxRedemptions} > 0`),
  index("promotion_vouchers_promotion_idx").on(table.promotionId, table.createdAt),
]);

/** One discount per order. A use counts while its order stands: a cancelled or failed wash gives the use back. */
export const promotionRedemptionsTable = pgTable("promotion_redemptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  promotionId: uuid("promotion_id").notNull().references(() => promotionsTable.id, { onDelete: "restrict" }),
  voucherId: uuid("voucher_id").references(() => promotionVouchersTable.id, { onDelete: "restrict" }),
  orderId: integer("order_id").notNull().references(() => washOrdersTable.id, { onDelete: "restrict" }),
  customerId: integer("customer_id").references(() => usersTable.id, { onDelete: "set null" }),
  plateKey: text("plate_key"),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("promotion_redemptions_order_unique").on(table.orderId),
  index("promotion_redemptions_promotion_idx").on(table.promotionId, table.plateKey),
  index("promotion_redemptions_voucher_idx").on(table.voucherId),
  check("promotion_redemptions_amount_check", sql`${table.amount} > 0`),
]);

export type Promotion = typeof promotionsTable.$inferSelect;
