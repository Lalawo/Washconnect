import {
  date,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./branches";
import { usersTable } from "./users";
import { washSessionsTable } from "./washSessions";
import { washOrdersTable, washVisitsTable } from "./washVisits";

export const operationShiftsTable = pgTable(
  "operation_shifts",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "restrict" }),
    staffUserId: text("staff_user_id").notNull(),
    status: text("status").notNull().default("open"),
    openingCash: numeric("opening_cash", { precision: 15, scale: 2 }).notNull().default("0"),
    expectedCash: numeric("expected_cash", { precision: 15, scale: 2 }),
    countedCash: numeric("counted_cash", { precision: 15, scale: 2 }),
    variance: numeric("variance", { precision: 15, scale: 2 }),
    openingNote: text("opening_note"),
    closingNote: text("closing_note"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (table) => [
    index("operation_shifts_branch_status_idx").on(table.branchId, table.status),
    uniqueIndex("operation_shifts_open_staff_unique")
      .on(table.branchId, table.staffUserId)
      .where(sql`${table.status} = 'open'`),
  ],
);

export const branchTransactionsTable = pgTable(
  "branch_transactions",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull().unique(),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "restrict" }),
    shiftId: integer("shift_id").references(() => operationShiftsTable.id, { onDelete: "set null" }),
    visitId: integer("visit_id").references(() => washVisitsTable.id, { onDelete: "set null" }),
    orderId: integer("order_id").references(() => washOrdersTable.id, { onDelete: "set null" }),
    sessionId: integer("session_id").references(() => washSessionsTable.id, { onDelete: "set null" }),
    customerId: integer("customer_id").references(() => usersTable.id, { onDelete: "set null" }),
    originalTransactionId: integer("original_transaction_id"),
    transactionType: text("transaction_type").notNull(),
    paymentMethod: text("payment_method").notNull(),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    status: text("status").notNull().default("recorded"),
    idempotencyKey: text("idempotency_key"),
    actorId: text("actor_id"),
    reason: text("reason"),
    reference: text("reference"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("branch_transactions_branch_created_idx").on(table.branchId, table.createdAt),
    index("branch_transactions_shift_idx").on(table.shiftId),
    index("branch_transactions_order_idx").on(table.orderId),
    index("branch_transactions_original_idx").on(table.originalTransactionId),
    uniqueIndex("branch_transactions_idempotency_unique").on(table.idempotencyKey),
  ],
);

export const branchSettlementTermsTable = pgTable("branch_settlement_terms", {
  branchId: integer("branch_id").primaryKey().references(() => branchesTable.id, { onDelete: "cascade" }),
  platformFeePercent: numeric("platform_fee_percent", { precision: 5, scale: 2 }).notNull(),
  partnerSharePercent: numeric("partner_share_percent", { precision: 5, scale: 2 }).notNull(),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const dailySettlementsTable = pgTable(
  "daily_settlements",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "restrict" }),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    platformFeePercent: numeric("platform_fee_percent", { precision: 5, scale: 2 }).notNull(),
    partnerSharePercent: numeric("partner_share_percent", { precision: 5, scale: 2 }).notNull(),
    grossCollected: numeric("gross_collected", { precision: 15, scale: 2 }).notNull(),
    refunds: numeric("refunds", { precision: 15, scale: 2 }).notNull(),
    adjustments: numeric("adjustments", { precision: 15, scale: 2 }).notNull(),
    receivables: numeric("receivables", { precision: 15, scale: 2 }).notNull(),
    netCollected: numeric("net_collected", { precision: 15, scale: 2 }).notNull(),
    platformFee: numeric("platform_fee", { precision: 15, scale: 2 }).notNull(),
    partnerShare: numeric("partner_share", { precision: 15, scale: 2 }).notNull(),
    payoutDue: numeric("payout_due", { precision: 15, scale: 2 }).notNull(),
    status: text("status").notNull().default("closed"),
    preparedBy: text("prepared_by"),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
    paidBy: text("paid_by"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    payoutReference: text("payout_reference"),
  },
  (table) => [
    uniqueIndex("daily_settlements_branch_date_unique").on(table.branchId, table.businessDate),
    index("daily_settlements_branch_date_idx").on(table.branchId, table.businessDate),
  ],
);

export const insertOperationShiftSchema = createInsertSchema(operationShiftsTable).omit({
  id: true,
  openedAt: true,
  closedAt: true,
});
export type InsertOperationShift = z.infer<typeof insertOperationShiftSchema>;
export type OperationShift = typeof operationShiftsTable.$inferSelect;
export type BranchTransaction = typeof branchTransactionsTable.$inferSelect;
export type BranchSettlementTerms = typeof branchSettlementTermsTable.$inferSelect;
export type DailySettlement = typeof dailySettlementsTable.$inferSelect;
